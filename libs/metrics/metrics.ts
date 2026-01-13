type CounterKey = string;
type HistogramKey = string;

interface MetricEntry {
  name: string;
  labels: Record<string, string>;
  value: number;
}

interface HistogramEntry {
  name: string;
  labels: Record<string, string>;
  values: number[];
}

const counters = new Map<string, MetricEntry>();
const histograms = new Map<string, HistogramEntry>();

/**
 * Increment a counter metric
 * @param name - Metric name (e.g., "http_requests_total")
 * @param labels - Label key-value pairs
 * @param by - Increment amount (default: 1)
 */
export function inc(name: string, labels: Record<string, string> = {}, by = 1): void {
  const key = `${name}${JSON.stringify(labels)}`;
  const existing = counters.get(key);
  if (existing) {
    existing.value += by;
  } else {
    counters.set(key, { name, labels, value: by });
  }
}

/**
 * Observe a histogram value
 * @param name - Metric name (e.g., "http_request_duration_seconds")
 * @param labels - Label key-value pairs
 * @param value - Observed value
 */
export function observe(name: string, labels: Record<string, string> = {}, value: number): void {
  const key = `${name}${JSON.stringify(labels)}`;
  const existing = histograms.get(key);
  if (existing) {
    existing.values.push(value);
  } else {
    histograms.set(key, { name, labels, values: [value] });
  }
}

export function snapshot(): Record<string, number> {
  const result: Record<string, number> = {};
  for (const entry of counters.values()) {
    const key = `${entry.name}${JSON.stringify(entry.labels)}`;
    result[key] = entry.value;
  }
  return result;
}

/**
 * Format labels for Prometheus export
 */
function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels)
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`)
    .join(',');
  return entries ? `{${entries}}` : '';
}

/**
 * Export metrics in Prometheus format
 * Supports counters and histograms
 */
export function exportPrometheus(): string {
  const lines: string[] = [];
  
  // Export counters
  for (const entry of counters.values()) {
    const labels = formatLabels(entry.labels);
    lines.push(`${entry.name}${labels} ${entry.value}`);
  }
  
  // Export histograms (simplified - sum and count)
  for (const entry of histograms.values()) {
    const labels = formatLabels(entry.labels);
    const sum = entry.values.reduce((a, b) => a + b, 0);
    const count = entry.values.length;
    lines.push(`${entry.name}_sum${labels} ${sum}`);
    lines.push(`${entry.name}_count${labels} ${count}`);
    
    // Simple buckets for demo (p50, p95, p99)
    const sorted = [...entry.values].sort((a, b) => a - b);
    if (sorted.length > 0) {
      const p50 = sorted[Math.floor(sorted.length * 0.5)] || 0;
      const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
      const p99 = sorted[Math.floor(sorted.length * 0.99)] || 0;
      lines.push(`${entry.name}_p50${labels} ${p50}`);
      lines.push(`${entry.name}_p95${labels} ${p95}`);
      lines.push(`${entry.name}_p99${labels} ${p99}`);
    }
  }
  
  return lines.join('\n') + '\n';
}



