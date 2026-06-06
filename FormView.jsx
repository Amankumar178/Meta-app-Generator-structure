import React, { useState, useEffect } from 'react';

export default function FormView({ collection, record, userRole, onClose, onSave, triggerToast }) {
  const [formData, setFormData] = useState({});
  const [metadataJson, setMetadataJson] = useState('{}');
  const [errors, setErrors] = useState({});

  const fields = collection.fields || [];
  const isEdit = !!record;

  useEffect(() => {
    if (record) {
      // Load standard fields
      const initialForm = {};
      fields.forEach((f) => {
        initialForm[f.name] = record[f.name] ?? '';
      });
      setFormData(initialForm);

      // Load metadata
      if (record._metadata) {
        setMetadataJson(JSON.stringify(record._metadata, null, 2));
      } else {
        setMetadataJson('{}');
      }
    } else {
      // Load default values for new record
      const initialForm = {};
      fields.forEach((f) => {
        initialForm[f.name] = f.default !== undefined ? f.default : '';
      });
      setFormData(initialForm);
      setMetadataJson('{}');
    }
  }, [record, collection]);

  const handleChange = (name, val) => {
    setFormData({ ...formData, [name]: val });
    // Clear validation error on type
    if (errors[name]) {
      setErrors({ ...errors, [name]: '' });
    }
  };

  const validate = () => {
    const newErrors = {};
    fields.forEach((f) => {
      const val = formData[f.name];
      if (f.required && (val === undefined || val === null || val === '')) {
        newErrors[f.name] = `${f.name} is required.`;
      }
      
      // Coerce client-side validation just to guide users (errors will not block backend though)
      if (f.type === 'number' && val !== '' && isNaN(Number(val))) {
        newErrors[f.name] = 'Must be a valid number.';
      }
    });

    try {
      JSON.parse(metadataJson);
    } catch (e) {
      newErrors._metadata = 'Invalid JSON metadata format.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) {
      triggerToast('Please correct validation errors first.', 'error');
      return;
    }

    // Merge standard data with metadata
    const parsedMetadata = JSON.parse(metadataJson);
    const payload = {
      ...formData,
      _metadata: parsedMetadata
    };

    const url = isEdit
      ? `/api/db/${collection.name}/${record.id}`
      : `/api/db/${collection.name}`;
    
    const method = isEdit ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `token-${userRole}-current`
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json();
        
        if (data.warnings && data.warnings.length > 0) {
          triggerToast(`Saved with ${data.warnings.length} schema corrections.`, 'warning');
        } else {
          triggerToast('Record saved successfully.', 'success');
        }
        
        onSave();
      } else {
        const err = await res.json();
        triggerToast(err.error || 'Failed to save record.', 'error');
      }
    } catch (err) {
      triggerToast('Network request failed.', 'error');
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content">
        <div className="modal-header">
          <h3>{isEdit ? 'Update' : 'Add New'} {collection.label}</h3>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {fields.map((field) => {
              const error = errors[field.name];
              const value = formData[field.name];

              return (
                <div key={field.name} className="form-group">
                  <label>
                    {field.name}
                    {field.required && <span style={{ color: 'var(--error)', marginLeft: '4px' }}>*</span>}
                  </label>
                  
                  {field.type === 'select' ? (
                    <select
                      className="form-control"
                      value={value}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    >
                      <option value="">Select option</option>
                      {field.options?.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : field.type === 'boolean' ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px' }}>
                      <input
                        type="checkbox"
                        checked={!!value}
                        onChange={(e) => handleChange(field.name, e.target.checked ? 1 : 0)}
                        style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>True / Yes</span>
                    </div>
                  ) : field.type === 'date' ? (
                    <input
                      type="date"
                      className="form-control"
                      value={value}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    />
                  ) : field.type === 'number' ? (
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={value}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    />
                  ) : (
                    <input
                      type="text"
                      className="form-control"
                      value={value}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    />
                  )}

                  {error && (
                    <div style={{ color: 'var(--error)', fontSize: '0.75rem', marginTop: '4px' }}>
                      {error}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Advanced Metadata Section (flexible schema-less inputs) */}
            <div className="form-group" style={{ marginTop: '24px', borderTop: '1px dashed var(--border-color)', paddingTop: '20px' }}>
              <label>Additional JSON Metadata (flexible columns)</label>
              <textarea
                className="json-textarea"
                style={{ height: '80px', fontSize: '0.8rem', marginTop: '8px' }}
                value={metadataJson}
                onChange={(e) => {
                  setMetadataJson(e.target.value);
                  if (errors._metadata) setErrors({ ...errors, _metadata: '' });
                }}
                spellCheck="false"
                placeholder='{ "custom_column": "value" }'
              />
              {errors._metadata && (
                <div style={{ color: 'var(--error)', fontSize: '0.75rem', marginTop: '4px' }}>
                  {errors._metadata}
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary">Save Record</button>
          </div>
        </form>
      </div>
    </div>
  );
}
