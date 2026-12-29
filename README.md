# ACADEMIA ZULANA · Registro de cuotas y cursos

App web para gestionar alumnos, cursos, inscripciones, cuotas mensuales y pagos de la academia de peluquería.

## Funciones

- **Panel**: cobrado en el mes, alumnos activos, cuotas vencidas y deuda total.
- **Alumnos**: alta y edición, búsqueda, ficha con el estado de cada cuota, baja o finalización de cursos, acceso directo a WhatsApp.
- **Cursos**: cuota mensual, matrícula, duración y horario.
- **Cuotas**: se generan solas cada mes para cada inscripción activa. Filtros por estado (vencida, pendiente, parcial, pagada) y botón **Cobrar**.
- **Pagos**: historial por mes, totales por medio de pago, recibo imprimible y exportación a CSV (Excel).
- **Ajustes**: día de vencimiento, copia de seguridad (descargar / restaurar) y datos de ejemplo.

## Cómo usarla

Abrí `index.html` en el navegador. No necesita instalación ni servidor.

Si `nube-config.js` tiene la dirección del servidor, los datos se guardan en la nube y se entra con cuenta (ver `cloudflare/LEEME.md`). Si está vacía, se guardan **en el navegador de la computadora donde se usa**. Descargá una copia de seguridad desde *Ajustes* de forma periódica, y usala también para pasar los datos a otra computadora.

## Estructura

- `index.html` – estructura de la página
- `styles.css` – estilos (bordó con detalles en dorado)
- `app.js` – lógica de la app
- `logos.js` – logo e isologo de Zulana
- `manifest.webmanifest`, `iconos/` – nombre e ícono al instalarla en el celular o la computadora
- `nube.js`, `nube-config.js` – cuenta y sincronización con la nube
- `cloudflare/` – servidor y base de datos
