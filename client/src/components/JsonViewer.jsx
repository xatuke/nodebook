import React, { useState } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';

function JsonViewer({ data, depth = 0, expandedState, onExpandedChange }) {
  const [localExpanded, setLocalExpanded] = useState({});
  
  // Use provided state or local state
  const expanded = expandedState || localExpanded;
  const setExpanded = onExpandedChange || setLocalExpanded;

  const toggleExpand = (key) => {
    setExpanded(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const renderValue = (value, key = '') => {
    if (value === null) return <span className="json-null">null</span>;
    if (value === undefined) return <span className="json-null">undefined</span>;
    
    const type = typeof value;
    
    if (type === 'string') {
      return <span className="json-string">"{value}"</span>;
    }
    
    if (type === 'number') {
      return <span className="json-number">{value}</span>;
    }
    
    if (type === 'boolean') {
      return <span className="json-boolean">{value.toString()}</span>;
    }
    
    if (Array.isArray(value)) {
      if (value.length === 0) return <span className="json-array">[]</span>;
      
      const isExpanded = depth < 1 ? (expanded[key] !== false) : (expanded[key] === true);
      
      return (
        <span className="json-array">
          <span 
            className="json-toggle" 
            onClick={() => toggleExpand(key)}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            [{value.length}]
          </span>
          {isExpanded && (
            <div className="json-nested">
              {value.map((item, index) => (
                <div key={index} className="json-item">
                  <span className="json-key">{index}:</span> {renderValue(item, `${key}[${index}]`)}
                </div>
              ))}
            </div>
          )}
        </span>
      );
    }
    
    if (type === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return <span className="json-object">{}</span>;
      
      const isExpanded = depth < 1 ? (expanded[key] !== false) : (expanded[key] === true);
      
      return (
        <span className="json-object">
          <span 
            className="json-toggle" 
            onClick={() => toggleExpand(key)}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {`{${keys.length}}`}
          </span>
          {isExpanded && (
            <div className="json-nested">
              {keys.map((k) => (
                <div key={k} className="json-item">
                  <span className="json-key">"{k}":</span> {renderValue(value[k], `${key}.${k}`)}
                </div>
              ))}
            </div>
          )}
        </span>
      );
    }
    
    return <span>{String(value)}</span>;
  };

  return (
    <div className="json-viewer">
      {renderValue(data, 'root')}
    </div>
  );
}

export default JsonViewer;