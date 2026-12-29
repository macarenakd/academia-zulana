# Envío de recibos desde info@academiazulana.com (Hostinger)

Hay que subir dos archivos al hosting, una sola vez.

| Archivo | Dónde va | Qué tiene |
|---|---|---|
| `enviar-recibo.php` | `public_html/recibos/` | El programa que envía el mail. No tiene contraseñas. |
| `config-recibos.php` | La carpeta que contiene a `public_html` (en Hostinger: `domains/recibos.academiazulana.com/`) | La contraseña del mail y la clave de la app. Como está afuera de `public_html`, nadie la puede abrir desde internet. |

## Pasos

1. En la app, en el dispositivo del cliente: **Ajustes → Recibos por mail → Copiar clave**.
2. En `config-recibos-EJEMPLO.php`, reemplazá la contraseña del mail info@academiazulana.com y la clave que copiaste. Guardalo con el nombre `config-recibos.php`.
3. En hPanel de Hostinger, entrá al sitio **recibos.academiazulana.com** (el sitio PHP aparte, porque el de academiazulana.com está hecho con el creador de sitios) → **Archivos → Administrador de archivos**.
4. Abrí `domains/recibos.academiazulana.com/` y subí `config-recibos.php` ahí, al lado de `public_html` (no adentro).
5. Entrá a `public_html`, creá la carpeta `recibos` y subí `enviar-recibo.php` adentro.
6. En la app, en **Dirección del archivo de envío**, poné `https://recibos.academiazulana.com/recibos/enviar-recibo.php` y tocá **Guardar y probar**. Tiene que decir «Conectado: los recibos van a salir desde info@academiazulana.com».
7. Mandate un recibo de prueba a tu propio mail.

**Para revisar:** si abrís `https://recibos.academiazulana.com/recibos/enviar-recibo.php` en el navegador, tiene que decir «El archivo de envío está funcionando». Si dice que no encuentra config-recibos.php, te muestra en qué carpeta lo busca.

## Seguridad

- La contraseña del mail queda solo en Hostinger, fuera de la carpeta pública. No está en la app ni en GitHub.
- Sin la clave secreta, el archivo no envía nada.
- Solo responde a la app (https://app.academiazulana.com y, durante el cambio de link, https://macarenakd.github.io).
- Como máximo envía 40 mails por hora y 200 por día. Los números se cambian en `config-recibos.php`.
- El texto del mail se arma en el servidor y no acepta texto de afuera. Así no sirve para mandar spam.
- Si cambiás la contraseña del mail, actualizala en `config-recibos.php`.
