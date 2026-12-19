/** AAAA-MM-DD en la hora del PM, no en UTC: a las 00:30 en España «hoy» ya es el día siguiente que en UTC. */
export function dia(t = Date.now()) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
