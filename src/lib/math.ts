export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sum(values: number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return sum(values) / values.length;
}

export function variance(values: number[], sample = true): number {
  if (values.length < 2) return 0;
  const mu = mean(values);
  let acc = 0;
  for (const value of values) {
    const d = value - mu;
    acc += d * d;
  }
  return acc / (values.length - (sample ? 1 : 0));
}

export function stdev(values: number[], sample = true): number {
  return Math.sqrt(Math.max(0, variance(values, sample)));
}

export function covariance(a: number[], b: number[], sample = true): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let acc = 0;
  for (let i = 0; i < n; i += 1) acc += (a[i] - ma) * (b[i] - mb);
  return acc / (n - (sample ? 1 : 0));
}

export function correlation(a: number[], b: number[]): number {
  const sa = stdev(a);
  const sb = stdev(b);
  if (sa === 0 || sb === 0) return 0;
  return covariance(a, b) / (sa * sb);
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

export function skewness(values: number[]): number {
  const n = values.length;
  if (n < 3) return 0;
  const mu = mean(values);
  const sd = stdev(values);
  if (sd === 0) return 0;
  let acc = 0;
  for (const value of values) acc += ((value - mu) / sd) ** 3;
  return (n / ((n - 1) * (n - 2))) * acc;
}

export function excessKurtosis(values: number[]): number {
  const n = values.length;
  if (n < 4) return 0;
  const mu = mean(values);
  const sd = stdev(values);
  if (sd === 0) return 0;
  let acc = 0;
  for (const value of values) acc += ((value - mu) / sd) ** 4;
  const num = (n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3));
  const adj = (3 * (n - 1) * (n - 1)) / ((n - 2) * (n - 3));
  return num * acc - adj;
}

export function zeros(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

export function identity(n: number): number[][] {
  const m = zeros(n, n);
  for (let i = 0; i < n; i += 1) m[i][i] = 1;
  return m;
}

export function matVec(matrix: number[][], vector: number[]): number[] {
  return matrix.map((row) => row.reduce((acc, value, i) => acc + value * vector[i], 0));
}

export function dot(a: number[], b: number[]): number {
  let acc = 0;
  for (let i = 0; i < a.length; i += 1) acc += a[i] * b[i];
  return acc;
}

export function transpose(matrix: number[][]): number[][] {
  if (matrix.length === 0) return [];
  return matrix[0].map((_, col) => matrix.map((row) => row[col]));
}

export function invert(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  if (n === 0 || matrix.some((row) => row.length !== n)) return null;
  const a = matrix.map((row, i) => [...row, ...identity(n)[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = a[pivot];
      a[pivot] = tmp;
    }
    const diag = a[col][col];
    for (let j = 0; j < 2 * n; j += 1) a[col][j] /= diag;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = 0; j < 2 * n; j += 1) a[row][j] -= factor * a[col][j];
    }
  }
  return a.map((row) => row.slice(n));
}

export function covarianceMatrix(series: number[][]): number[][] {
  const n = series.length;
  const cov = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    for (let j = i; j < n; j += 1) {
      const value = covariance(series[i], series[j]);
      cov[i][j] = value;
      cov[j][i] = value;
    }
  }
  return cov;
}

export function shrinkCovariance(cov: number[][], intensity = 0.2): number[][] {
  const n = cov.length;
  if (n === 0) return cov;
  const vols = cov.map((row, i) => Math.sqrt(Math.max(row[i], 1e-12)));
  let corrSum = 0;
  let corrCount = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      corrSum += cov[i][j] / (vols[i] * vols[j]);
      corrCount += 1;
    }
  }
  const avgCorr = corrCount > 0 ? corrSum / corrCount : 0;
  const target = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      target[i][j] = i === j ? cov[i][i] : avgCorr * vols[i] * vols[j];
    }
  }
  const delta = clamp(intensity, 0, 1);
  return cov.map((row, i) => row.map((value, j) => (1 - delta) * value + delta * target[i][j]));
}

export function portfolioVol(weights: number[], cov: number[][]): number {
  const sigmaW = matVec(cov, weights);
  return Math.sqrt(Math.max(0, dot(weights, sigmaW)));
}

export function annualizeReturn(dailyMean: number): number {
  return dailyMean * 252;
}

export function annualizeVol(dailyVol: number): number {
  return dailyVol * Math.sqrt(252);
}

export function normalCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

export function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1 / (1 + p * ax);
  const y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax);
  return sign * y;
}

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function randNormal(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  const v = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function cholesky(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const L = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let sumVal = 0;
      for (let k = 0; k < j; k += 1) sumVal += L[i][k] * L[j][k];
      if (i === j) {
        const diag = matrix[i][i] - sumVal;
        if (diag <= 1e-14) return null;
        L[i][j] = Math.sqrt(diag);
      } else {
        L[i][j] = (matrix[i][j] - sumVal) / L[j][j];
      }
    }
  }
  return L;
}
