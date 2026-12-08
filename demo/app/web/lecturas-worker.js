self.onmessage = async ({ data }) => {
  try {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(data.carpeta, { create: true });
    for (const { nombre, datos } of data.archivos) {
      const g = await (await d.getFileHandle(nombre, { create: true })).createSyncAccessHandle();
      try {
        g.truncate(0);
        for (let i = 0; i < datos.byteLength;) {
          const n = g.write(datos.subarray(i), { at: i });
          if (!n) throw new DOMException('Espacio insuficiente en el dispositivo.', 'QuotaExceededError');
          i += n;
        }
        g.flush();
      } finally { g.close(); }
    }
    self.postMessage({ listo: true });
  } catch (e) { self.postMessage({ error: String(e?.message ?? e) }); }
};
