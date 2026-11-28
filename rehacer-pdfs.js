// Rehace y guarda los PDFs de cotizaciones que no tienen PDF en Supabase (bucket privado "cotizaciones-pdf").
// Usa el mismo generador del cotizador, con el número y la fecha original. No cambia datos ni totales.
//
//   node rehacer-pdfs.js --prueba COT-424 COT-GOB-012   → solo genera los PDF en ./pdf-prueba (no sube nada)
//   node rehacer-pdfs.js                                → sube todas las que no tienen PDF (salta la papelera)
//
// Necesita SUPABASE_URL y SUPABASE_SERVICE_KEY en el entorno.
const fs = require('fs');
const path = require('path');

process.env.ANTHROPIC_API_KEY ||= 'no-se-usa';
const prueba = process.argv.includes('--prueba');
const numeros = process.argv.slice(2).filter(a => !a.startsWith('--'));

(async () => {
  const URL = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!URL || !KEY) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY.');

  if (prueba) {
    // Modo prueba: genera en disco sin subir, interceptando la subida y el guardado del enlace
    const salida = path.join(__dirname, 'pdf-prueba');
    fs.mkdirSync(salida, { recursive: true });
    const fetchReal = global.fetch;
    global.fetch = async (url, op = {}) => {
      if (op.method === 'POST' && String(url).includes('/storage/v1/object/')) {
        const nombre = decodeURIComponent(String(url).split('/').pop());
        fs.writeFileSync(path.join(salida, nombre), op.body);
        return { ok: true, text: async () => '' };
      }
      if (op.method === 'PATCH') return { ok: true, text: async () => '' };
      return fetchReal(url, op);
    };
  }

  const { rehacerPdfCotizacion, cerrarNavegador } = require('./server.js');
  let lista = numeros;
  if (!lista.length) {
    const r = await fetch(`${URL}/rest/v1/cotizaciones?select=numero,estado,pdf_url,datos->items&order=created_at.asc`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
    const filas = await r.json();
    lista = filas.filter(f => !f.pdf_url && f.estado !== 'eliminado' && Array.isArray(f.items) && f.items.length).map(f => f.numero);
  }
  console.log(`${lista.length} cotizaciones por procesar${prueba ? ' (prueba, sin subir)' : ''}`);
  let ok = 0; const fallas = [];
  for (const numero of lista) {
    try { await rehacerPdfCotizacion(numero); ok++; process.stdout.write(ok % 25 ? '.' : ` ${ok}\n`) }
    catch (err) { fallas.push(`${numero}: ${err.message}`) }
  }
  await cerrarNavegador();
  console.log(`\nListo: ${ok} PDFs${prueba ? ' en pdf-prueba/' : ' subidos'}. Fallas: ${fallas.length}`);
  fallas.forEach(f => console.log('  ' + f));
  process.exit(0);
})().catch(err => { console.error(err.message); process.exit(1); });
