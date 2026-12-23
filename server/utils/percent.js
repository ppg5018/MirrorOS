// Clamp a value to a whole percentage. Unlike `parseInt(v) || fallback`, a real
// 0 stays 0; only a missing or non-numeric value gives the fallback.
function percent(value, fallback) {
  const n = parseInt(value, 10)
  if (Number.isNaN(n)) return fallback
  return Math.min(100, Math.max(0, n))
}

module.exports = { percent }
