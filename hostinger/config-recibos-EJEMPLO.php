<?php
// Copiá este archivo como config-recibos.php y subilo a la carpeta de tu cuenta de Hostinger
// que está AFUERA de public_html (la que contiene a public_html). Así nadie lo puede abrir desde internet.
return [
    'servidor'     => 'ssl://smtp.hostinger.com:465',
    'usuario'      => 'info@academiazulana.com',
    'contrasena'   => 'ACÁ VA LA CONTRASEÑA DEL MAIL',
    'nombre'       => 'Academia Zulana',
    // La misma clave que muestra la app en Ajustes → Recibos por mail
    'clave'        => 'ACÁ VA LA CLAVE DE LA APP',
    // Desde dónde se puede usar (la dirección de la app)
    'origenes'     => ['https://app.academiazulana.com', 'https://macarenakd.github.io'],
    'max_por_hora' => 40,
    'max_por_dia'  => 200,
];
