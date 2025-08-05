const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { VM } = require('vm2');
const WebSocket = require('ws');
const http = require('http');
const { spawn } = require('child_process');
const { exec } = require('child_process');
const { promisify } = require('util');

const execAsync = promisify(exec);
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname, '../client/dist')));

const NOTEBOOKS_DIR = path.join(__dirname, '../notebooks');
const NOTEBOOK_MODULES_DIR = path.join(__dirname, '../notebook_modules');

// Ensure directories exist
Promise.all([
  fs.mkdir(NOTEBOOKS_DIR, { recursive: true }),
  fs.mkdir(NOTEBOOK_MODULES_DIR, { recursive: true })
]).catch(console.error);

// WebSocket connections for real-time updates
const clients = new Map();

wss.on('connection', (ws) => {
  const clientId = uuidv4();
  clients.set(clientId, ws);

  ws.on('close', () => {
    clients.delete(clientId);
  });
});

// Broadcast updates to all connected clients
function broadcast(data) {
  const message = JSON.stringify(data);
  clients.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  });
}

// Get notebook-specific module path
function getNotebookModulePath(notebookId) {
  return path.join(NOTEBOOK_MODULES_DIR, notebookId);
}

// Initialize notebook environment
async function initializeNotebookEnvironment(notebookId) {
  const modulePath = getNotebookModulePath(notebookId);
  
  try {
    await fs.mkdir(modulePath, { recursive: true });
    
    // Create package.json if it doesn't exist
    const packageJsonPath = path.join(modulePath, 'package.json');
    try {
      await fs.access(packageJsonPath);
    } catch {
      const packageJson = {
        name: `notebook-${notebookId}`,
        version: "1.0.0",
        private: true,
        dependencies: {}
      };
      await fs.writeFile(packageJsonPath, JSON.stringify(packageJson, null, 2));
    }
  } catch (error) {
    console.error('Error initializing notebook environment:', error);
  }
}

// API Routes

// Get all notebooks
app.get('/api/notebooks', async (req, res) => {
  try {
    const files = await fs.readdir(NOTEBOOKS_DIR);
    const notebooks = [];
    
    for (const file of files) {
      if (file.endsWith('.json')) {
        const content = await fs.readFile(path.join(NOTEBOOKS_DIR, file), 'utf8');
        const notebook = JSON.parse(content);
        notebooks.push({
          id: notebook.id,
          name: notebook.name,
          createdAt: notebook.createdAt,
          updatedAt: notebook.updatedAt,
          dependencies: notebook.dependencies || {}
        });
      }
    }
    
    res.json(notebooks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get specific notebook
app.get('/api/notebooks/:id', async (req, res) => {
  try {
    const notebookPath = path.join(NOTEBOOKS_DIR, `${req.params.id}.json`);
    const content = await fs.readFile(notebookPath, 'utf8');
    const notebook = JSON.parse(content);
    
    // Get installed packages
    try {
      const packageJsonPath = path.join(getNotebookModulePath(notebook.id), 'package.json');
      const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
      notebook.dependencies = packageJson.dependencies || {};
    } catch {
      notebook.dependencies = {};
    }
    
    res.json(notebook);
  } catch (error) {
    res.status(404).json({ error: 'Notebook not found' });
  }
});

// Create new notebook
app.post('/api/notebooks', async (req, res) => {
  try {
    const notebook = {
      id: uuidv4(),
      name: req.body.name || 'Untitled Notebook',
      cells: [],
      dependencies: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    
    await fs.writeFile(
      path.join(NOTEBOOKS_DIR, `${notebook.id}.json`),
      JSON.stringify(notebook, null, 2)
    );
    
    // Initialize notebook environment
    await initializeNotebookEnvironment(notebook.id);
    
    broadcast({ type: 'notebook_created', notebook });
    res.json(notebook);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update notebook
app.put('/api/notebooks/:id', async (req, res) => {
  try {
    const notebookPath = path.join(NOTEBOOKS_DIR, `${req.params.id}.json`);
    const notebook = {
      ...req.body,
      updatedAt: new Date().toISOString()
    };
    
    await fs.writeFile(notebookPath, JSON.stringify(notebook, null, 2));
    broadcast({ type: 'notebook_updated', notebook });
    res.json(notebook);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete notebook
app.delete('/api/notebooks/:id', async (req, res) => {
  try {
    const notebookPath = path.join(NOTEBOOKS_DIR, `${req.params.id}.json`);
    await fs.unlink(notebookPath);
    
    // Clean up notebook modules
    const modulePath = getNotebookModulePath(req.params.id);
    try {
      await fs.rm(modulePath, { recursive: true, force: true });
    } catch (error) {
      console.error('Error cleaning up notebook modules:', error);
    }
    
    broadcast({ type: 'notebook_deleted', id: req.params.id });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Helper function to format results for display
function formatResult(value) {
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

// Execute code cell
app.post('/api/execute', async (req, res) => {
  const { code, cellId, notebookId } = req.body;
  const startTime = Date.now();
  
  try {
    // Check if this is an npm install command
    const npmInstallMatch = code.trim().match(/^npm\s+i(?:nstall)?\s+(.+)$/);
    
    if (npmInstallMatch) {
      // Handle npm install
      const packages = npmInstallMatch[1];
      const modulePath = getNotebookModulePath(notebookId);
      
      // Ensure notebook environment is initialized
      await initializeNotebookEnvironment(notebookId);
      
      broadcast({
        type: 'output',
        cellId,
        notebookId,
        output: `Installing packages: ${packages}\n`
      });
      
      try {
        // Use spawn for better cross-platform compatibility
        const npmProcess = spawn('npm', ['install', ...packages.split(' ')], {
          cwd: modulePath,
          env: process.env,
          shell: false
        });

        let outputData = '';
        let errorData = '';

        npmProcess.stdout.on('data', (data) => {
          const output = data.toString();
          outputData += output;
          broadcast({
            type: 'output',
            cellId,
            notebookId,
            output: output
          });
        });

        npmProcess.stderr.on('data', (data) => {
          const output = data.toString();
          errorData += output;
          broadcast({
            type: 'output',
            cellId,
            notebookId,
            output: output,
            isError: false // npm writes progress to stderr
          });
        });

        npmProcess.on('close', async (code) => {
          if (code === 0) {
            // Update notebook dependencies
            try {
              const packageJsonPath = path.join(modulePath, 'package.json');
              const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
              
              broadcast({
                type: 'dependencies_updated',
                notebookId,
                dependencies: packageJson.dependencies || {}
              });
              
              res.json({
                result: 'Packages installed successfully',
                executionTime: Date.now() - startTime
              });
            } catch (error) {
              res.json({
                error: `Failed to read package.json: ${error.message}`,
                executionTime: Date.now() - startTime
              });
            }
          } else {
            res.json({
              error: `npm install failed with code ${code}`,
              executionTime: Date.now() - startTime
            });
          }
        });

        npmProcess.on('error', (error) => {
          broadcast({
            type: 'output',
            cellId,
            notebookId,
            output: `Error: ${error.message}\n`,
            isError: true
          });
          
          res.json({
            error: error.message,
            executionTime: Date.now() - startTime
          });
        });
      } catch (error) {
        broadcast({
          type: 'output',
          cellId,
          notebookId,
          output: `Error installing packages: ${error.message}\n`,
          isError: true
        });
        
        res.json({
          error: error.message,
          executionTime: Date.now() - startTime
        });
      }
    } else {
      // Regular code execution
      const modulePath = getNotebookModulePath(notebookId);
      
      // Create a custom require function for the notebook
      const customRequire = (moduleName) => {
        try {
          // First try to load from notebook's node_modules
          return require(require.resolve(moduleName, { paths: [modulePath] }));
        } catch {
          // Fall back to global require
          return require(moduleName);
        }
      };
      
      // Check if code uses ES6 modules
      const usesESModules = /\b(import|export)\s+(?:(?:\{[^}]*\}|\*|\w+)(?:\s*,\s*)?)*\s*(?:from\s+)?/.test(code);
      
      if (usesESModules) {
        // For ES6 modules, we need to transform the code
        try {
          // Transform ES6 imports to CommonJS
          let transformedCode = code;
          
          // Handle import statements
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
          
          // Handle export statements (basic support)
          transformedCode = transformedCode.replace(/export\s+(?:default\s+)?/g, 'module.exports = ');
          
          // Always wrap in async function for ES6 module code to support top-level await
          // Also return the last expression value if it exists
          const lines = transformedCode.trim().split('\n');
          const lastLine = lines[lines.length - 1].trim();
          
          // Check if last line is an expression (not a statement)
          // Look for variable names or property accesses at the end
          if (lastLine && !lastLine.endsWith(';') && !lastLine.startsWith('//') && 
              !lastLine.match(/^(if|for|while|function|class|const|let|var|return|import|export)/) &&
              (lastLine.match(/^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/) || 
               lastLine.match(/^[a-zA-Z_$][\w$]*\[[^\]]+\]$/))) {
            lines[lines.length - 1] = `return ${lastLine}`;
          }
          
          transformedCode = `(async () => {\n${lines.join('\n')}\n})()`;
          
          const vm = new VM({
            timeout: 30000, // Increased timeout for async operations
            sandbox: {
              console: {
                log: (...args) => {
                  broadcast({
                    type: 'output',
                    cellId,
                    notebookId,
                    output: args.map(arg => formatResult(arg)).join(' ') + '\n'
                  });
                },
                error: (...args) => {
                  broadcast({
                    type: 'output',
                    cellId,
                    notebookId,
                    output: args.map(arg => formatResult(arg)).join(' ') + '\n',
                    isError: true
                  });
                }
              },
              require: customRequire,
              module: { exports: {} },
              exports: {},
              __dirname: modulePath,
              __filename: path.join(modulePath, 'cell.js'),
              process: {
                ...process,
                cwd: () => modulePath
              }
            }
          });
          
          const result = vm.run(transformedCode);
          const executionTime = Date.now() - startTime;
          
          // Handle promises (from async functions)
          if (result && typeof result.then === 'function') {
            result.then(asyncResult => {
              res.json({
                result: asyncResult !== undefined ? formatResult(asyncResult) : undefined,
                executionTime
              });
            }).catch(error => {
              res.json({
                error: error.message,
                executionTime
              });
            });
          } else {
            res.json({
              result: result !== undefined ? formatResult(result) : undefined,
              executionTime
            });
          }
        } catch (error) {
          res.json({
            error: error.message,
            executionTime: Date.now() - startTime
          });
        }
      } else {
        // Regular CommonJS code
        let codeToRun = code;
        
        // Check for top-level await in CommonJS code
        const hasAwait = /\bawait\b/.test(code);
        if (hasAwait) {
          // Check if it's already in an async context
          const isInAsyncContext = /async\s+function|\basync\s*\(|\basync\s*\w+\s*=/.test(code);
          if (!isInAsyncContext) {
            // Add return for last expression if it exists
            const lines = code.trim().split('\n');
            const lastLine = lines[lines.length - 1].trim();
            
            // Check if last line is an expression (not a statement)
            // Look for variable names or property accesses at the end
            if (lastLine && !lastLine.endsWith(';') && !lastLine.startsWith('//') && 
                !lastLine.match(/^(if|for|while|function|class|const|let|var|return|import|export)/) &&
                (lastLine.match(/^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/) || 
                 lastLine.match(/^[a-zA-Z_$][\w$]*\[[^\]]+\]$/))) {
              lines[lines.length - 1] = `return ${lastLine}`;
            }
            
            codeToRun = `(async () => {\n${lines.join('\n')}\n})()`;
          }
        } else {
          // For sync code, also handle last expression
          const lines = code.trim().split('\n');
          const lastLine = lines[lines.length - 1].trim();
          
          // Check if last line is an expression (not a statement)
          if (lastLine && !lastLine.endsWith(';') && !lastLine.startsWith('//') && 
              !lastLine.match(/^(if|for|while|function|class|const|let|var|return)/)) {
            lines[lines.length - 1] = `${lastLine}`;
            codeToRun = lines.join('\n');
          }
        }
        
        const vm = new VM({
          timeout: 30000, // Increased timeout for async operations
          sandbox: {
            console: {
              log: (...args) => {
                broadcast({
                  type: 'output',
                  cellId,
                  notebookId,
                  output: args.map(arg => formatResult(arg)).join(' ') + '\n'
                });
              },
              error: (...args) => {
                broadcast({
                  type: 'output',
                  cellId,
                  notebookId,
                  output: args.map(arg => formatResult(arg)).join(' ') + '\n',
                  isError: true
                });
              }
            },
            require: customRequire,
            __dirname: modulePath,
            __filename: path.join(modulePath, 'cell.js'),
            process: {
              ...process,
              cwd: () => modulePath
            }
          }
        });
        
        try {
          const result = vm.run(codeToRun);
          const executionTime = Date.now() - startTime;
          
          // Handle promises (from async functions)
          if (result && typeof result.then === 'function') {
            result.then(asyncResult => {
              res.json({
                result: asyncResult !== undefined ? formatResult(asyncResult) : undefined,
                executionTime
              });
            }).catch(error => {
              res.json({
                error: error.message,
                executionTime
              });
            });
          } else {
            res.json({
              result: result !== undefined ? formatResult(result) : undefined,
              executionTime
            });
          }
        } catch (error) {
          res.json({
            error: error.message,
            executionTime: Date.now() - startTime
          });
        }
      }
    }
  } catch (error) {
    res.json({
      error: error.message,
      executionTime: Date.now() - startTime
    });
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Nodebook server running on port ${PORT}`);
});