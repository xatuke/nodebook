import React, { useState, useEffect, useRef } from 'react';
import Cell from './Cell';
import { ArrowLeft, Plus, Save, Package, RefreshCw, Square, Play } from 'lucide-react';
import axios from 'axios';

function Notebook({ notebook, onSave, onClose, ws }) {
  const [cells, setCells] = useState(notebook.cells || []);
  const [name, setName] = useState(notebook.name);
  const [hasChanges, setHasChanges] = useState(false);
  const [dependencies, setDependencies] = useState(notebook.dependencies || {});
  const [showDependencies, setShowDependencies] = useState(false);
  const [lastSaved, setLastSaved] = useState(new Date());
  const [kernelStatus, setKernelStatus] = useState('starting');
  const [variables, setVariables] = useState([]);
  const autoSaveTimerRef = useRef(null);

  useEffect(() => {
    if (ws) {
      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        
        if (data.type === 'output' && data.notebookId === notebook.id) {
          setCells(prevCells => 
            prevCells.map(cell => 
              cell.id === data.cellId
                ? { ...cell, outputs: [...(cell.outputs || []), data.output] }
                : cell
            )
          );
        } else if (data.type === 'dependencies_updated' && data.notebookId === notebook.id) {
          setDependencies(data.dependencies);
        } else if (data.type === 'kernel_restarted' && data.notebookId === notebook.id) {
          setKernelStatus('ready');
          setVariables([]);
        } else if (data.type === 'context_update' && data.notebookId === notebook.id) {
          setVariables(data.variables || []);
        }
      };
    }
  }, [ws, notebook.id]);

  // Start kernel when notebook opens
  useEffect(() => {
    startKernel();
    return () => {
      // Optionally stop kernel when closing notebook
      // stopKernel();
    };
  }, [notebook.id]);

  // Auto-save functionality
  useEffect(() => {
    if (hasChanges) {
      // Clear existing timer
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      
      // Set new timer for auto-save (3 seconds after last change)
      autoSaveTimerRef.current = setTimeout(() => {
        handleSave();
      }, 3000);
    }
    
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [cells, name, dependencies, hasChanges]);

  const addCell = (index) => {
    const newCell = {
      id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
      type: 'code',
      content: '',
      outputs: []
    };
    
    const newCells = [...cells];
    newCells.splice(index + 1, 0, newCell);
    setCells(newCells);
    setHasChanges(true);
  };

  const updateCell = (cellId, updates) => {
    setCells(prevCells =>
      prevCells.map(cell =>
        cell.id === cellId ? { ...cell, ...updates } : cell
      )
    );
    setHasChanges(true);
  };

  const deleteCell = (cellId) => {
    setCells(prevCells => prevCells.filter(cell => cell.id !== cellId));
    setHasChanges(true);
  };

  const moveCell = (cellId, direction) => {
    const index = cells.findIndex(cell => cell.id === cellId);
    if (
      (direction === 'up' && index === 0) ||
      (direction === 'down' && index === cells.length - 1)
    ) {
      return;
    }

    const newCells = [...cells];
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    [newCells[index], newCells[newIndex]] = [newCells[newIndex], newCells[index]];
    setCells(newCells);
    setHasChanges(true);
  };

  const handleSave = () => {
    onSave({
      ...notebook,
      name,
      cells,
      dependencies
    });
    setHasChanges(false);
    setLastSaved(new Date());
  };

  const startKernel = async () => {
    try {
      setKernelStatus('starting');
      await axios.post(`/api/notebooks/${notebook.id}/kernel/start`);
      setKernelStatus('ready');
    } catch (error) {
      console.error('Failed to start kernel:', error);
      setKernelStatus('error');
    }
  };

  const restartKernel = async () => {
    try {
      setKernelStatus('restarting');
      await axios.post(`/api/notebooks/${notebook.id}/kernel/restart`);
      setKernelStatus('ready');
      // Clear all cell outputs
      setCells(prevCells => 
        prevCells.map(cell => ({ ...cell, outputs: [] }))
      );
    } catch (error) {
      console.error('Failed to restart kernel:', error);
      setKernelStatus('error');
    }
  };

  const stopKernel = async () => {
    try {
      await axios.post(`/api/notebooks/${notebook.id}/kernel/stop`);
      setKernelStatus('stopped');
    } catch (error) {
      console.error('Failed to stop kernel:', error);
    }
  };

  return (
    <div className="notebook">
      <div className="notebook-header">
        <div className="header-left">
          <button className="btn btn-icon" onClick={onClose}>
            <ArrowLeft size={20} />
          </button>
          <input
            type="text"
            className="notebook-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setHasChanges(true);
            }}
          />
        </div>
        <div className="header-right">
          <div className={`kernel-status kernel-${kernelStatus}`}>
            <span className="kernel-dot"></span>
            <span className="kernel-text">
              {kernelStatus === 'ready' ? 'Ready' : 
               kernelStatus === 'starting' ? 'Starting...' :
               kernelStatus === 'restarting' ? 'Restarting...' :
               kernelStatus === 'stopped' ? 'Stopped' : 'Error'}
            </span>
          </div>
          
          <button 
            className="btn btn-icon"
            onClick={restartKernel}
            title="Restart kernel (clears all variables)"
            disabled={kernelStatus === 'restarting'}
          >
            <RefreshCw size={18} />
          </button>
          
          {variables.length > 0 && (
            <div className="variables-info" title={`Variables: ${variables.join(', ')}`}>
              <span className="var-count">{variables.length} vars</span>
            </div>
          )}
          
          {Object.keys(dependencies).length > 0 && (
            <button 
              className="btn btn-icon"
              onClick={() => setShowDependencies(!showDependencies)}
              title="View dependencies"
            >
              <Package size={20} />
              <span className="badge">{Object.keys(dependencies).length}</span>
            </button>
          )}
          
          {hasChanges ? (
            <span className="unsaved-indicator">Unsaved changes</span>
          ) : (
            <span className="saved-indicator">Saved</span>
          )}
          
          <button className="btn btn-icon" onClick={handleSave} title={`Last saved: ${lastSaved.toLocaleTimeString()}`}>
            <Save size={20} />
          </button>
        </div>
      </div>

      {showDependencies && (
        <div className="dependencies-panel">
          <h3>Installed Packages</h3>
          <div className="dependencies-list">
            {Object.entries(dependencies).map(([name, version]) => (
              <div key={name} className="dependency-item">
                <span className="dependency-name">{name}</span>
                <span className="dependency-version">{version}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="cells-container">
        {cells.length === 0 && (
          <div className="empty-notebook">
            <button
              className="btn btn-primary"
              onClick={() => addCell(-1)}
            >
              <Plus size={16} />
              Add First Cell
            </button>
            <p className="hint">Tip: Use `npm install package-name` in a cell to add dependencies</p>
          </div>
        )}

        {cells.map((cell, index) => (
          <Cell
            key={cell.id}
            cell={cell}
            notebookId={notebook.id}
            onUpdate={updateCell}
            onDelete={deleteCell}
            onMove={moveCell}
            onAddBelow={() => addCell(index)}
          />
        ))}
      </div>
    </div>
  );
}

export default Notebook;