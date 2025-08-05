import React, { useState, useEffect } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { Play, Trash2, ChevronUp, ChevronDown, ChevronRight, Plus, Loader, Maximize2, Minimize2 } from 'lucide-react';
import axios from 'axios';
import JsonViewer from './JsonViewer';

function Cell({ cell, notebookId, onUpdate, onDelete, onMove, onAddBelow }) {
  const [isRunning, setIsRunning] = useState(false);
  const [isOutputCollapsed, setIsOutputCollapsed] = useState(cell.outputCollapsed || false);
  const [isOutputHidden, setIsOutputHidden] = useState(cell.outputHidden || false);
  const [jsonExpanded, setJsonExpanded] = useState(cell.jsonExpanded || {});
  const isNpmInstall = cell.content.trim().match(/^npm\s+i(?:nstall)?\s+/);
  
  // Update cell when collapse state changes
  useEffect(() => {
    if (cell.outputCollapsed !== isOutputCollapsed) {
      onUpdate(cell.id, { outputCollapsed: isOutputCollapsed });
    }
  }, [isOutputCollapsed]);
  
  // Update cell when output hidden state changes
  useEffect(() => {
    if (cell.outputHidden !== isOutputHidden) {
      onUpdate(cell.id, { outputHidden: isOutputHidden });
    }
  }, [isOutputHidden]);
  
  // Update cell when JSON expansion state changes
  useEffect(() => {
    if (JSON.stringify(cell.jsonExpanded) !== JSON.stringify(jsonExpanded)) {
      onUpdate(cell.id, { jsonExpanded });
    }
  }, [jsonExpanded]);

  const runCell = async () => {
    setIsRunning(true);
    onUpdate(cell.id, { outputs: [] });

    try {
      const response = await axios.post('/api/execute', {
        code: cell.content,
        cellId: cell.id,
        notebookId
      });

      if (response.data.error) {
        onUpdate(cell.id, {
          outputs: [`Error: ${response.data.error}`],
          executionTime: response.data.executionTime
        });
      } else if (response.data.result) {
        onUpdate(cell.id, {
          outputs: [...(cell.outputs || []), response.data.result],
          executionTime: response.data.executionTime
        });
      } else {
        onUpdate(cell.id, {
          executionTime: response.data.executionTime
        });
      }
    } catch (error) {
      onUpdate(cell.id, {
        outputs: [`Error: ${error.message}`]
      });
    } finally {
      setIsRunning(false);
    }
  };

  const renderOutput = () => {
    if (!cell.outputs || cell.outputs.length === 0) return null;

    const output = cell.outputs.join('');
    
    // Try to parse as JSON
    try {
      const jsonData = JSON.parse(output);
      return (
        <JsonViewer 
          data={jsonData} 
          expandedState={jsonExpanded}
          onExpandedChange={setJsonExpanded}
        />
      );
    } catch {
      // Not JSON, render as text
      const lines = output.split('\n');
      const shouldCollapse = lines.length > 10;
      const displayLines = isOutputCollapsed ? lines.slice(0, 10) : lines;
      
      return (
        <>
          <pre>{displayLines.join('\n')}</pre>
          {shouldCollapse && (
            <button
              className="output-toggle"
              onClick={() => setIsOutputCollapsed(!isOutputCollapsed)}
            >
              {isOutputCollapsed ? (
                <>Show more ({lines.length - 10} lines)</>
              ) : (
                <>Show less</>
              )}
            </button>
          )}
        </>
      );
    }
  };

  return (
    <div className="cell">
      <div className="cell-toolbar">
        <button
          className="btn btn-icon btn-sm"
          onClick={runCell}
          disabled={isRunning}
          title={isNpmInstall ? "Install packages" : "Run cell"}
        >
          {isRunning ? <Loader size={14} className="spinning" /> : <Play size={14} />}
        </button>
        <button
          className="btn btn-icon btn-sm"
          onClick={() => onMove(cell.id, 'up')}
          title="Move up"
        >
          <ChevronUp size={14} />
        </button>
        <button
          className="btn btn-icon btn-sm"
          onClick={() => onMove(cell.id, 'down')}
          title="Move down"
        >
          <ChevronDown size={14} />
        </button>
        <button
          className="btn btn-icon btn-sm"
          onClick={onAddBelow}
          title="Add cell below"
        >
          <Plus size={14} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-danger"
          onClick={() => onDelete(cell.id)}
          title="Delete cell"
        >
          <Trash2 size={14} />
        </button>
        {cell.executionTime && (
          <span className="execution-time">
            {cell.executionTime}ms
          </span>
        )}
        {isRunning && isNpmInstall && (
          <span className="install-status">Installing packages...</span>
        )}
      </div>

      <div className="cell-content">
        <CodeMirror
          value={cell.content}
          height="auto"
          minHeight="60px"
          maxHeight="400px"
          extensions={[javascript({ jsx: true })]}
          theme={oneDark}
          onChange={(value) => onUpdate(cell.id, { content: value })}
          placeholder={isNpmInstall ? "// npm install package-name" : "// Enter Node.js code here..."}
        />
      </div>

      {cell.outputs && cell.outputs.length > 0 && (
        <div className={`cell-output ${isNpmInstall ? 'npm-output' : ''}`}>
          <div className="output-header">
            <button
              className="output-collapse-btn"
              onClick={() => setIsOutputHidden(!isOutputHidden)}
              title={isOutputHidden ? "Show output" : "Hide output"}
            >
              {isOutputHidden ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
            <span className="output-label">{isNpmInstall ? 'Installation Output:' : 'Output:'}</span>
          </div>
          {!isOutputHidden && renderOutput()}
        </div>
      )}
    </div>
  );
}

export default Cell;