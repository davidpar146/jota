# PDF de los documentos (jsPDF 4.2.1 y jspdf-autotable 5.0.9)

Copia sin cambios de los paquetes oficiales de npm:

| Archivo | Viene de | Licencia |
|---|---|---|
| `jspdf.umd.min.js` | `jspdf@4.2.1`, `dist/jspdf.umd.min.js` (github.com/parallax/jsPDF) | MIT, ver `LICENSE-jspdf` |
| `jspdf.plugin.autotable.min.js` | `jspdf-autotable@5.0.9`, `dist/jspdf.plugin.autotable.min.js` (github.com/simonbengtsson/jsPDF-AutoTable) | MIT, ver `LICENSE-autotable` |

Se sirven desde la propia app para que hacer un PDF no dependa de otro sitio. `modulos/documentos.js` los carga, en ese orden, solo cuando se abre un documento; nunca al abrir la app.
Se usa la letra Helvetica que trae todo lector de PDF: por eso los archivos pesan poco y no hay fuentes que cargar.
