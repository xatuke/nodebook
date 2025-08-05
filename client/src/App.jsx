import React, { useState, useEffect } from 'react';
import NotebookList from './components/NotebookList';
import Notebook from './components/Notebook';
import axios from 'axios';

function App() {
  const [notebooks, setNotebooks] = useState([]);
  const [activeNotebook, setActiveNotebook] = useState(null);
  const [ws, setWs] = useState(null);

  useEffect(() => {
    fetchNotebooks();
    
    // Setup WebSocket connection
    const websocket = new WebSocket('ws://localhost:3001');
    
    websocket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      switch (data.type) {
        case 'notebook_created':
          setNotebooks(prev => [...prev, data.notebook]);
          break;
        case 'notebook_updated':
          if (activeNotebook?.id === data.notebook.id) {
            setActiveNotebook(data.notebook);
          }
          break;
        case 'notebook_deleted':
          setNotebooks(prev => prev.filter(nb => nb.id !== data.id));
          if (activeNotebook?.id === data.id) {
            setActiveNotebook(null);
          }
          break;
      }
    };
    
    setWs(websocket);
    
    return () => {
      websocket.close();
    };
  }, []);

  const fetchNotebooks = async () => {
    try {
      const response = await axios.get('/api/notebooks');
      setNotebooks(response.data);
    } catch (error) {
      console.error('Failed to fetch notebooks:', error);
    }
  };

  const createNotebook = async (name) => {
    try {
      const response = await axios.post('/api/notebooks', { name });
      setActiveNotebook(response.data);
    } catch (error) {
      console.error('Failed to create notebook:', error);
    }
  };

  const openNotebook = async (id) => {
    try {
      const response = await axios.get(`/api/notebooks/${id}`);
      setActiveNotebook(response.data);
    } catch (error) {
      console.error('Failed to open notebook:', error);
    }
  };

  const saveNotebook = async (notebook) => {
    try {
      await axios.put(`/api/notebooks/${notebook.id}`, notebook);
    } catch (error) {
      console.error('Failed to save notebook:', error);
    }
  };

  const deleteNotebook = async (id) => {
    try {
      await axios.delete(`/api/notebooks/${id}`);
    } catch (error) {
      console.error('Failed to delete notebook:', error);
    }
  };

  return (
    <div className="app">
      {!activeNotebook ? (
        <NotebookList
          notebooks={notebooks}
          onCreateNotebook={createNotebook}
          onOpenNotebook={openNotebook}
          onDeleteNotebook={deleteNotebook}
        />
      ) : (
        <Notebook
          notebook={activeNotebook}
          onSave={saveNotebook}
          onClose={() => setActiveNotebook(null)}
          ws={ws}
        />
      )}
    </div>
  );
}

export default App;