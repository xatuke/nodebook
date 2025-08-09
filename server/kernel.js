const vm = require('vm');
const path = require('path');
const Module = require('module');

class NotebookKernel {
  constructor(notebookId, modulePath) {
    this.notebookId = notebookId;
    this.modulePath = modulePath;
    this.outputs = [];
    this.context = {};
    this.initializeContext();
  }

  initializeContext() {
    // Create a new context with necessary globals
    this.context = vm.createContext({
      console: {
        log: (...args) => {
          const output = args.map(arg => this.formatResult(arg)).join(' ') + '\n';
          this.outputs.push({ type: 'log', content: output });
        },
        error: (...args) => {
          const output = args.map(arg => this.formatResult(arg)).join(' ') + '\n';
          this.outputs.push({ type: 'error', content: output });
        },
        warn: (...args) => {
          const output = args.map(arg => this.formatResult(arg)).join(' ') + '\n';
          this.outputs.push({ type: 'log', content: output });
        },
        info: (...args) => {
          const output = args.map(arg => this.formatResult(arg)).join(' ') + '\n';
          this.outputs.push({ type: 'log', content: output });
        }
      },
      require: this.createRequire(),
      module: { exports: {} },
      exports: {},
      __dirname: this.modulePath,
      __filename: path.join(this.modulePath, 'cell.js'),
      process: {
        env: process.env,
        cwd: () => this.modulePath,
        version: process.version,
        versions: process.versions,
        platform: process.platform,
        arch: process.arch
      },
      Buffer: Buffer,
      setTimeout: setTimeout,
      setInterval: setInterval,
      clearTimeout: clearTimeout,
      clearInterval: clearInterval,
      setImmediate: setImmediate,
      clearImmediate: clearImmediate,
      Promise: Promise,
      Error: Error,
      Array: Array,
      Object: Object,
      String: String,
      Number: Number,
      Boolean: Boolean,
      Date: Date,
      RegExp: RegExp,
      Math: Math,
      JSON: JSON,
      parseInt: parseInt,
      parseFloat: parseFloat,
      isNaN: isNaN,
      isFinite: isFinite,
      encodeURI: encodeURI,
      decodeURI: decodeURI,
      encodeURIComponent: encodeURIComponent,
      decodeURIComponent: decodeURIComponent
    });
  }

  createRequire() {
    // Create a require function that looks in notebook's node_modules first
    const self = this;
    return function(moduleName) {
      try {
        // Create a new module for resolution
        const requireModule = new Module(path.join(self.modulePath, 'cell.js'));
        requireModule.paths = Module._nodeModulePaths(self.modulePath);
        return requireModule.require(moduleName);
      } catch (error) {
        // Fall back to global require
        return require(moduleName);
      }
    };
  }

  formatResult(value) {
    if (value === undefined) return undefined;
    if (value === null) return 'null';
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value, null, 2);
      } catch (e) {
        return String(value);
      }
    }
    return String(value);
  }

  async execute(code, cellId) {
    this.outputs = []; // Clear outputs for this execution
    const startTime = Date.now();

    try {
      // Transform ES6 imports to CommonJS
      let transformedCode = code;
      
      if (/\bimport\s+/.test(code)) {
        transformedCode = transformedCode.replace(
          /import\s+(?:(\{[^}]*\})|(\*\s+as\s+\w+)|(\w+))\s+from\s+['"]([^'"]+)['"]/g,
          (match, namedImports, namespaceImport, defaultImport, moduleName) => {
            if (namedImports) {
              return `const ${namedImports} = require('${moduleName}')`;
            } else if (namespaceImport) {
              return `const ${namespaceImport.replace('* as ', '')} = require('${moduleName}')`;
            } else if (defaultImport) {
              return `const ${defaultImport} = require('${moduleName}')`;
            }
            return match;
          }
        );
      }

      // Handle top-level await
      let wrappedCode = transformedCode;
      const hasAwait = /\bawait\b/.test(transformedCode) && !/\basync\s+function|\basync\s*\(/.test(transformedCode);
      
      if (hasAwait) {
        // For async code, we need to handle variable declarations specially
        // Extract all variable declarations
        const varDeclarations = [];
        const varPattern = /(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=/g;
        let match;
        while ((match = varPattern.exec(transformedCode)) !== null) {
          varDeclarations.push(match[1]);
        }
        
        // Create assignments to preserve variables in context
        const assignments = varDeclarations.map(v => `this.${v} = ${v};`).join('\n');
        
        wrappedCode = `
          (async () => {
            ${transformedCode}
            ${assignments}
          }).call(this)
        `;
      }

      // Execute the code
      const script = new vm.Script(wrappedCode, {
        filename: 'cell.js',
        displayErrors: true
      });
      
      const result = script.runInContext(this.context);
      
      // Handle async results
      let finalResult = result;
      if (result && typeof result.then === 'function') {
        finalResult = await result;
      }

      // Try to get the value of the last expression if it's a variable
      let lastValue = undefined;
      const lines = code.trim().split('\n');
      const lastLine = lines[lines.length - 1].trim();
      
      // Check if last line is a simple variable reference
      if (lastLine && 
          !lastLine.includes('=') &&
          !lastLine.endsWith(';') && 
          !lastLine.startsWith('//') && 
          !lastLine.match(/^(if|for|while|function|class|const|let|var|return|import|export|console\.)/) &&
          lastLine.match(/^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/)) {
        try {
          const valueScript = new vm.Script(lastLine);
          lastValue = valueScript.runInContext(this.context);
        } catch (e) {
          // Variable might not exist, ignore
        }
      }

      // Get all user-defined variables
      const builtins = new Set([
        'console', 'require', 'module', 'exports', '__dirname', '__filename', 
        'process', 'Buffer', 'setTimeout', 'setInterval', 'clearTimeout', 
        'clearInterval', 'setImmediate', 'clearImmediate', 'Promise', 'Error',
        'Array', 'Object', 'String', 'Number', 'Boolean', 'Date', 'RegExp',
        'Math', 'JSON', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
        'encodeURI', 'decodeURI', 'encodeURIComponent', 'decodeURIComponent'
      ]);
      
      const variables = Object.keys(this.context).filter(key => !builtins.has(key));

      return {
        result: lastValue !== undefined ? this.formatResult(lastValue) : 
                finalResult !== undefined ? this.formatResult(finalResult) : undefined,
        outputs: this.outputs,
        executionTime: Date.now() - startTime,
        context: variables
      };
    } catch (error) {
      return {
        error: error.message,
        outputs: this.outputs,
        executionTime: Date.now() - startTime
      };
    }
  }

  restart() {
    this.outputs = [];
    this.context = {};
    this.initializeContext();
  }

  destroy() {
    this.context = null;
    this.outputs = [];
  }
}

module.exports = NotebookKernel;