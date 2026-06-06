import React, { useState } from 'react';
import FormView from './FormView.jsx';

export default function TableView({ view, collection, data, userRole, checkPermission, onDataUpdate, triggerToast, translate }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterColumn, setFilterColumn] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  
  // CSV Import state
  const [csvText, setCsvText] = useState('');
  const [csvHeaders, setCsvHeaders] = useState([]);
  const [csvRows, setCsvRows] = useState([]);
  const [columnMap, setColumnMap] = useState({}); // { schemaFieldName: csvHeaderName }

  const fields = collection.fields || [];
  const features = view.features || {};

  // Check RBAC permissions for current actions
  const canCreate = checkPermission(userRole, collection.name, 'create');
  const canUpdate = checkPermission(userRole, collection.name, 'update');
  const canDelete = checkPermission(userRole, collection.name, 'delete');

  // Filter columns that are 'select' types for filter dropdowns
  const filterableFields = fields.filter((f) => f.type === 'select');

  // --- Filtering & Searching Logic ---
  const filteredData = data.filter((row) => {
    // 1. Search filter
    const matchesSearch = searchTerm === '' || Object.values(row).some((val) => {
      if (typeof val === 'object' && val !== null) return false;
      return String(val).toLowerCase().includes(searchTerm.toLowerCase());
    });

    // 2. Select filter
    const matchesSelect = !filterColumn || !filterValue || String(row[filterColumn]) === String(filterValue);

    return matchesSearch && matchesSelect;
  });

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this record?')) return;
    try {
      const res = await fetch(`/api/db/${collection.name}/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `token-${userRole}-current` }
      });
      if (res.ok) {
        triggerToast('Record deleted.', 'success');
        onDataUpdate();
      } else {
        const err = await res.json();
        triggerToast(err.error || 'Failed to delete record.', 'error');
      }
    } catch (err) {
      triggerToast('Server connection failed.', 'error');
    }
  };

  const handleOpenAddForm = () => {
    setSelectedRecord(null);
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (record) => {
    setSelectedRecord(record);
    setIsFormOpen(true);
  };

  // --- Export Data ---
  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(filteredData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${collection.name}_export.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    triggerToast('Records exported as JSON.', 'success');
  };

  // --- CSV Import Modal Flow ---
  // Simple CSV text parser (handles standard commas, ignores nested commas in quotes for brevity)
  const parseCSVText = (text) => {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) return { headers: [], rows: [] };

    const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, ''));
    const rows = lines.slice(1).map(line => {
      // Split by comma but respect basic double quotes
      const cells = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"' || char === "'") {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          cells.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      cells.push(current.trim());
      
      const rowObj = {};
      headers.forEach((h, idx) => {
        rowObj[h] = cells[idx] !== undefined ? cells[idx].replace(/^["']|["']$/g, '') : '';
      });
      return rowObj;
    });

    return { headers, rows };
  };

  const handleCsvTextChange = (e) => {
    const text = e.target.value;
    setCsvText(text);
    const { headers, rows } = parseCSVText(text);
    setCsvHeaders(headers);
    setCsvRows(rows);

    // Auto-map headers matching schema field names exactly
    const initialMap = {};
    fields.forEach((f) => {
      const match = headers.find(h => h.toLowerCase() === f.name.toLowerCase());
      if (match) {
        initialMap[f.name] = match;
      }
    });
    setColumnMap(initialMap);
  };

  const handleMapChange = (fieldName, csvHeader) => {
    setColumnMap({ ...columnMap, [fieldName]: csvHeader });
  };

  const handleImportSubmit = async () => {
    if (csvRows.length === 0) {
      triggerToast('Please input CSV text first.', 'error');
      return;
    }

    // Remap CSV rows into collection schemas
    const mappedRecords = csvRows.map((csvRow) => {
      const dbRow = {};
      fields.forEach((field) => {
        const mappedHeader = columnMap[field.name];
        if (mappedHeader) {
          dbRow[field.name] = csvRow[mappedHeader];
        }
      });
      return dbRow;
    });

    try {
      const res = await fetch(`/api/db/${collection.name}/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `token-${userRole}-current`
        },
        body: JSON.stringify({ records: mappedRecords })
      });

      if (res.ok) {
        const data = await res.json();
        const { inserted, warningsCount, errors } = data.summary;
        
        if (errors.length > 0) {
          triggerToast(`Imported ${inserted} records. ${errors.length} rows failed.`, 'warning');
        } else {
          triggerToast(`Successfully imported ${inserted} records from CSV.`, 'success');
        }
        
        setIsCsvModalOpen(false);
        setCsvText('');
        setCsvHeaders([]);
        setCsvRows([]);
        setColumnMap({});
        
        onDataUpdate();
      } else {
        const err = await res.json();
        triggerToast(err.error || 'Failed to import CSV.', 'error');
      }
    } catch (err) {
      triggerToast('Connection failure during CSV import.', 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: '800' }}>
          {translate(collection.label)}
        </h2>
        
        <div className="btn-row">
          {features.csvImport && canCreate && (
            <button className="btn-secondary" onClick={() => setIsCsvModalOpen(true)}>
              📥 Import CSV
            </button>
          )}
          {features.export && (
            <button className="btn-secondary" onClick={handleExportJSON}>
              📤 Export JSON
            </button>
          )}
          {canCreate && (
            <button className="btn-primary" onClick={handleOpenAddForm}>
              ➕ New Entry
            </button>
          )}
        </div>
      </div>

      {/* Searching and Filter Bar */}
      <div className="table-actions">
        {features.search && (
          <div className="search-input-wrapper">
            <input
              type="text"
              className="form-control"
              placeholder="Search records..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ paddingLeft: '16px' }}
            />
          </div>
        )}

        {features.filter && filterableFields.length > 0 && (
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Filter:</span>
            <select 
              className="select-preset" 
              value={filterColumn} 
              onChange={(e) => { setFilterColumn(e.target.value); setFilterValue(''); }}
            >
              <option value="">Select Field</option>
              {filterableFields.map(f => (
                <option key={f.name} value={f.name}>{f.name}</option>
              ))}
            </select>
            
            {filterColumn && (
              <select 
                className="select-preset"
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
              >
                <option value="">All</option>
                {fields.find(f => f.name === filterColumn)?.options?.map(opt => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {/* Dynamic Data Table */}
      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>ID</th>
              {fields.map((field) => (
                <th key={field.name}>{field.name}</th>
              ))}
              <th>Extra Info</th>
              {(canUpdate || canDelete) && <th style={{ textAlign: 'right' }}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {filteredData.length === 0 ? (
              <tr>
                <td colSpan={fields.length + 3} className="empty-state">
                  No records found in this table.
                </td>
              </tr>
            ) : (
              filteredData.map((row) => (
                <tr key={row.id}>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--primary)' }}>
                    {row.id}
                  </td>
                  {fields.map((field) => (
                    <td key={field.name}>
                      {field.type === 'boolean' ? (
                        row[field.name] === 1 ? '✅' : '❌'
                      ) : (
                        String(row[field.name] ?? '')
                      )}
                    </td>
                  ))}
                  <td style={{ color: 'var(--text-disabled)', fontSize: '0.75rem', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {row._metadata && Object.keys(row._metadata).length > 0 
                      ? JSON.stringify(row._metadata) 
                      : '-'
                    }
                  </td>
                  {(canUpdate || canDelete) && (
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        {canUpdate && (
                          <button className="btn-icon edit" onClick={() => handleOpenEditForm(row)} title="Edit">
                            ✏️
                          </button>
                        )}
                        {canDelete && (
                          <button className="btn-icon delete" onClick={() => handleDelete(row.id)} title="Delete">
                            🗑️
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Dynamic Form Modal */}
      {isFormOpen && (
        <FormView
          collection={collection}
          record={selectedRecord}
          userRole={userRole}
          onClose={() => setIsFormOpen(false)}
          onSave={() => { setIsFormOpen(false); onDataUpdate(); }}
          triggerToast={triggerToast}
        />
      )}

      {/* CSV Import Modal */}
      {isCsvModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: '700px' }}>
            <div className="modal-header">
              <h3>Import CSV Data to {collection.label}</h3>
              <button className="btn-icon" onClick={() => setIsCsvModalOpen(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                Paste raw comma-separated values (CSV) text below. The first row must contain column headers.
              </p>
              
              <textarea
                className="json-textarea"
                style={{ height: '140px', marginBottom: '20px', fontSize: '0.8rem' }}
                placeholder="title,priority,status,dueDate&#10;Deploy Server,High,Todo,2026-06-12&#10;Audit Database,Critical,In Progress,2026-06-07"
                value={csvText}
                onChange={handleCsvTextChange}
              />

              {csvHeaders.length > 0 && (
                <div>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Map CSV Columns to Collection Fields</h4>
                  <div className="csv-mapper-list">
                    {fields.map((field) => (
                      <div key={field.name} className="csv-mapper-row">
                        <span>
                          Field: <strong>{field.name}</strong> ({field.type}) {field.required && <span style={{ color: 'var(--error)' }}>*</span>}
                        </span>
                        <select
                          className="csv-mapper-select"
                          value={columnMap[field.name] || ''}
                          onChange={(e) => handleMapChange(field.name, e.target.value)}
                        >
                          <option value="">-- Do Not Import --</option>
                          {csvHeaders.map(h => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: '16px', fontSize: '0.8rem', color: 'var(--primary)' }}>
                    ✔ Detected {csvRows.length} data rows from input text.
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setIsCsvModalOpen(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleImportSubmit} disabled={csvRows.length === 0}>
                Start Ingestion
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
