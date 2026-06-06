import React, { useState, useEffect } from 'react';

export default function DashboardView({ view, collectionsData, fetchCollectionData, translate }) {
  const widgets = view.widgets || [];

  // Group data to compute stat and chart values
  const computeStatValue = (widget) => {
    const data = collectionsData[widget.collection] || [];
    if (!widget.filter) return data.length;

    // Filter data matching keys
    return data.filter((row) => {
      return Object.keys(widget.filter).every((key) => {
        return String(row[key]) === String(widget.filter[key]);
      });
    }).length;
  };

  const computeChartData = (widget) => {
    const data = collectionsData[widget.collection] || [];
    const groupBy = widget.groupBy;
    if (!groupBy) return [];

    const counts = {};
    data.forEach((row) => {
      const val = row[groupBy] || 'Unassigned';
      counts[val] = (counts[val] || 0) + 1;
    });

    return Object.keys(counts).map((label) => ({
      label,
      value: counts[label]
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '30px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.75rem', fontWeight: '800' }}>
          {translate(view.label)}
        </h2>
        <button 
          className="btn-secondary" 
          style={{ padding: '6px 12px', fontSize: '0.8rem' }}
          onClick={() => {
            // Trigger refresh of all collection data referenced by widgets
            const collections = [...new Set(widgets.map(w => w.collection))];
            collections.forEach(col => fetchCollectionData(col));
          }}
        >
          🔄 Refresh Data
        </button>
      </div>

      {/* Stats Widgets Grid */}
      <div className="dashboard-grid">
        {widgets
          .filter((w) => w.type === 'stat')
          .map((widget) => {
            const val = computeStatValue(widget);
            return (
              <div key={widget.id} className="stat-card">
                <span className="stat-label">{translate(widget.label)}</span>
                <span className="stat-value">{val}</span>
              </div>
            );
          })}
      </div>

      {/* Charts Widgets Grid */}
      <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))' }}>
        {widgets
          .filter((w) => w.type === 'chart')
          .map((widget) => {
            const chartData = computeChartData(widget);
            const total = chartData.reduce((acc, curr) => acc + curr.value, 0);

            if (widget.chartType === 'pie') {
              // Build dynamic CSS Conic Gradient colors
              const colors = ['#8b5cf6', '#ec4899', '#10b981', '#f59e0b', '#3b82f6', '#64748b'];
              let currentPercentage = 0;
              const conicSlices = chartData.map((d, index) => {
                const percentage = total > 0 ? (d.value / total) * 100 : 0;
                const color = colors[index % colors.length];
                const start = currentPercentage;
                currentPercentage += percentage;
                return `${color} ${start}% ${currentPercentage}%`;
              });

              const backgroundStyle = conicSlices.length > 0
                ? `conic-gradient(${conicSlices.join(', ')})`
                : 'var(--border-color)';

              return (
                <div key={widget.id} className="chart-card">
                  <h3 className="chart-header">{translate(widget.label)}</h3>
                  {chartData.length === 0 ? (
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-disabled)' }}>
                      No data available
                    </div>
                  ) : (
                    <div className="pie-wrapper">
                      <div className="pie-visual" style={{ background: backgroundStyle }} />
                      <div className="pie-legend">
                        {chartData.map((d, idx) => (
                          <div key={idx} className="legend-item">
                            <span className="legend-dot" style={{ backgroundColor: colors[idx % colors.length] }} />
                            <span>
                              {d.label}: <strong>{d.value}</strong> ({total > 0 ? ((d.value / total) * 100).toFixed(0) : 0}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            // Default: Bar Chart
            const maxVal = Math.max(...chartData.map((d) => d.value), 1);

            return (
              <div key={widget.id} className="chart-card">
                <h3 className="chart-header">{translate(widget.label)}</h3>
                {chartData.length === 0 ? (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-disabled)' }}>
                    No data available
                  </div>
                ) : (
                  <div className="chart-visual-container">
                    {chartData.map((d, idx) => {
                      const heightPercent = (d.value / maxVal) * 80; // Scale to max 80% height
                      return (
                        <div key={idx} className="bar-wrapper">
                          <div className="bar" style={{ height: `${Math.max(heightPercent, 4)}%` }}>
                            <span className="bar-val">{d.value}</span>
                          </div>
                          <span className="bar-label" title={d.label}>{d.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
