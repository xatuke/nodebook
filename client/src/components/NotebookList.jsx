import React, { useState } from 'react';
import { Plus, Trash2, FileText } from 'lucide-react';

function NotebookList({ notebooks, onCreateNotebook, onOpenNotebook, onDeleteNotebook }) {
  const [newNotebookName, setNewNotebookName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const handleCreate = (e) => {
    e.preventDefault();
    if (newNotebookName.trim()) {
      onCreateNotebook(newNotebookName.trim());
      setNewNotebookName('');
      setShowCreateForm(false);
    }
  };

  return (
    <div className="notebook-list">
      <div className="header">
        <h1>NodeBook</h1>
        <p className="subtitle">Node.js Notebooks</p>
      </div>

      <div className="content">
        <div className="action-bar">
          <button
            className="btn btn-primary"
            onClick={() => setShowCreateForm(true)}
          >
            <Plus size={16} />
            New Notebook
          </button>
        </div>

        {showCreateForm && (
          <form onSubmit={handleCreate} className="create-form">
            <input
              type="text"
              placeholder="Notebook name..."
              value={newNotebookName}
              onChange={(e) => setNewNotebookName(e.target.value)}
              autoFocus
            />
            <div className="form-actions">
              <button type="submit" className="btn btn-sm">Create</button>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setShowCreateForm(false);
                  setNewNotebookName('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="notebooks-grid">
          {notebooks.map((notebook) => (
            <div
              key={notebook.id}
              className="notebook-card"
              onClick={() => onOpenNotebook(notebook.id)}
            >
              <FileText size={24} className="notebook-icon" />
              <h3>{notebook.name}</h3>
              <p className="notebook-date">
                {new Date(notebook.updatedAt).toLocaleDateString()}
              </p>
              <button
                className="delete-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm('Delete this notebook?')) {
                    onDeleteNotebook(notebook.id);
                  }
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>

        {notebooks.length === 0 && !showCreateForm && (
          <div className="empty-state">
            <FileText size={48} />
            <p>No notebooks yet</p>
            <p className="text-muted">Create your first notebook to get started</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default NotebookList;