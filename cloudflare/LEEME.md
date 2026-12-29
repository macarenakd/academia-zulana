# Datos en la nube (Cloudflare)

La app sigue publicada en GitHub Pages, en https://app.academiazulana.com (archivo `CNAME`). Este servidor guarda los datos en una base D1 para que se vean iguales en todos los dispositivos.

- `worker.js`: el servidor. `schema.sql`: las tablas. `wrangler.toml`: la configuración (sin contraseñas).
- `../nube.js`: la parte de la app que sincroniza. `../nube-config.js`: la dirección del servidor. Si está vacía, la app guarda solo en el navegador.

## Instalación

1. Crear la base D1 `academia-zulana` y ejecutar `schema.sql`.
2. Poner el `database_id` en `wrangler.toml` y publicar el Worker.
3. Crear el primer código de acceso: insertar en `invitaciones` el SHA-256 del código, sin mail, con rol `admin` y vencimiento en milisegundos.
4. Poner la dirección del Worker en `nube-config.js` y subir el número de versión (`?v=`) en `index.html`.

## Cómo funciona

- Cada alumno, curso, inscripción, pago y ajuste es un registro aparte con número de cambio. Si dos dispositivos tocan el mismo, se combinan campo por campo.
- Sin conexión se puede seguir cargando; se envía al volver.
- La contraseña no sale del dispositivo: se manda una clave derivada y en la base queda solo su hash.
- Solo se crean cuentas con un código de un solo uso. El mismo código sirve para cambiar una contraseña olvidada.
- Cada cambio queda anotado en `movimientos` con el usuario de la sesión. Solo lo lee la titular y la app no tiene forma de borrarlo.
- Los ajustes (colección `config`) los cambia solo la titular. Si los manda otro usuario, el servidor no los guarda; los demás datos del mismo envío sí.
