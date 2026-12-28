<?php
/*
 * Academia Zulana · envío de recibos por mail desde info@academiazulana.com
 * Va en Hostinger: public_html/recibos/enviar-recibo.php
 * La contraseña del mail NO va acá: va en config-recibos.php, FUERA de public_html.
 */
declare(strict_types=1);

// Solo responde a la app
$origen = $_SERVER['HTTP_ORIGIN'] ?? '';
$permitidos = ['https://macarenakd.github.io'];
header('Content-Type: application/json; charset=utf-8');
if (in_array($origen, $permitidos, true)) { header('Access-Control-Allow-Origin: ' . $origen); header('Vary: Origin'); }

// config-recibos.php va afuera de public_html. Se busca en la carpeta que contiene a public_html
// (y, por las dudas, una más arriba o al lado de este archivo).
$config = null;
foreach ([__DIR__ . '/../../config-recibos.php', __DIR__ . '/../../../config-recibos.php', __DIR__ . '/../config-recibos.php', __DIR__ . '/config-recibos.php'] as $ruta) {
    if (is_file($ruta)) { $config = require $ruta; break; }
}
if (!is_array($config)) { responder(['error' => 'config', 'detalle' => 'No encuentro config-recibos.php. Tiene que estar en ' . realpath(__DIR__ . '/../..')], 500); }
if (!empty($config['origenes']) && in_array($origen, $config['origenes'], true)) { header('Access-Control-Allow-Origin: ' . $origen); header('Vary: Origin'); }
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { responder(['ok' => true, 'mensaje' => 'El archivo de envío está funcionando. Ahora conectalo desde la app.'], 200); }

$crudo = file_get_contents('php://input', false, null, 0, 600000);
$p = json_decode((string) $crudo, true);
if (!is_array($p)) { responder(['error' => 'datos'], 400); }
if (!is_string($p['clave'] ?? null) || !hash_equals($config['clave'], $p['clave'])) { responder(['error' => 'clave'], 403); }

if (!empty($p['probar'])) { responder(['ok' => true, 'desde' => $config['usuario']]); }

// Límite de envíos por hora y por día (para que nadie lo use para mandar spam)
$cont = dirname($ruta) . '/recibos-contador.json';
$ahora = time();
$historial = is_file($cont) ? (json_decode((string) file_get_contents($cont), true) ?: []) : [];
$historial = array_values(array_filter($historial, fn($t) => $t > $ahora - 86400));
$ultimaHora = count(array_filter($historial, fn($t) => $t > $ahora - 3600));
if ($ultimaHora >= $config['max_por_hora'] || count($historial) >= $config['max_por_dia']) { responder(['error' => 'limite'], 429); }

$para = trim((string) ($p['para'] ?? ''));
if (!filter_var($para, FILTER_VALIDATE_EMAIL)) { responder(['error' => 'mail'], 400); }

// El texto del mail se arma acá, con los datos del recibo (no se acepta HTML de afuera)
$r = is_array($p['recibo'] ?? null) ? $p['recibo'] : [];
$t = fn($k) => htmlspecialchars(mb_substr((string) ($r[$k] ?? ''), 0, 200), ENT_QUOTES, 'UTF-8');
$nro = preg_replace('/\D/', '', (string) ($r['nro'] ?? '')) ?: '0';
$asunto = 'Recibo N° ' . $nro . ' · ' . mb_substr((string) ($r['concepto'] ?? ''), 0, 60) . ' · ' . $config['nombre'];
$html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#2b2627;max-width:620px;margin:0 auto">'
    . '<p style="font-size:20px;color:#6e1423;margin:0 0 4px"><strong>' . htmlspecialchars($config['nombre'], ENT_QUOTES, 'UTF-8') . '</strong></p>'
    . '<p style="color:#6e1423;margin:0 0 18px">Recibo N° ' . $nro . ' · ' . $t('fecha') . '</p>'
    . '<p style="font-size:15px">Hola ' . $t('nombre') . ', te enviamos el recibo de tu pago. Lo encontrás adjunto en PDF.</p>'
    . '<table style="border-collapse:collapse;font-size:14px;margin:12px 0">'
    . fila('Alumno', $t('alumno')) . fila('Curso', $t('curso')) . fila('Concepto', $t('concepto')) . fila('Medio de pago', $t('medio')) . fila('Total', '<strong>' . $t('total') . '</strong>')
    . '</table>'
    . ($t('recargo') !== '' ? '<p style="color:#8a8283;font-size:13px">Incluye recargo por pago fuera de término: ' . $t('recargo') . '.</p>' : '')
    . '<p style="color:#8a8283;font-size:12px;border-top:1px solid #eee;padding-top:12px">Documento no válido como factura. ¡Gracias!<br>'
    . htmlspecialchars($config['nombre'] . ' · ' . $config['usuario'], ENT_QUOTES, 'UTF-8') . '</p></div>';

$pdf = base64_decode((string) ($p['pdf'] ?? ''), true);
if ($pdf === false || strlen($pdf) > 400000 || strncmp($pdf, '%PDF', 4) !== 0) { responder(['error' => 'pdf'], 400); }

try {
    enviarSMTP($config, $para, $asunto, $html, $pdf, 'Recibo-' . $nro . '.pdf');
} catch (Throwable $e) {
    responder(['error' => 'smtp', 'detalle' => $e->getMessage()], 502);
}
$historial[] = $ahora;
@file_put_contents($cont, json_encode($historial), LOCK_EX);
responder(['ok' => true, 'desde' => $config['usuario']]);

/* ---------------- funciones ---------------- */

function responder(array $o, int $codigo = 200): void {
    http_response_code($codigo);
    echo json_encode($o, JSON_UNESCAPED_UNICODE);
    exit;
}
function fila(string $k, string $v): string {
    return '<tr><td style="padding:6px 16px 6px 0;color:#8a8283">' . $k . '</td><td style="padding:6px 0">' . $v . '</td></tr>';
}
function encabezado(string $s): string {
    return '=?UTF-8?B?' . base64_encode($s) . '?=';
}
// Cliente SMTP mínimo (SSL, puerto 465) para no depender de librerías
function enviarSMTP(array $c, string $para, string $asunto, string $html, string $pdf, string $archivo): void {
    $con = @stream_socket_client($c['servidor'], $errno, $errstr, 20);
    if (!$con) { throw new RuntimeException("No se pudo conectar al servidor de correo ($errstr)"); }
    stream_set_timeout($con, 20);
    $leer = function (array $esperado) use ($con): string {
        $todo = '';
        while (($linea = fgets($con, 1024)) !== false) {
            $todo .= $linea;
            if (strlen($linea) < 4 || $linea[3] === ' ') { break; }
        }
        if (!in_array((int) substr($todo, 0, 3), $esperado, true)) { throw new RuntimeException(trim($todo) ?: 'sin respuesta'); }
        return $todo;
    };
    $decir = function (string $cmd, array $esperado) use ($con, $leer): string {
        fwrite($con, $cmd . "\r\n");
        return $leer($esperado);
    };
    $leer([220]);
    $decir('EHLO academiazulana', [250]);
    $decir('AUTH LOGIN', [334]);
    $decir(base64_encode($c['usuario']), [334]);
    $decir(base64_encode($c['contrasena']), [235]);
    $decir('MAIL FROM:<' . $c['usuario'] . '>', [250]);
    $decir('RCPT TO:<' . $para . '>', [250, 251]);
    $decir('DATA', [354]);
    $limite = 'z' . bin2hex(random_bytes(12));
    $dominio = substr(strrchr($c['usuario'], '@'), 1);
    $msg = 'Date: ' . date('r') . "\r\n"
        . 'From: ' . encabezado($c['nombre']) . ' <' . $c['usuario'] . ">\r\n"
        . 'To: <' . $para . ">\r\n"
        . 'Reply-To: <' . $c['usuario'] . ">\r\n"
        . 'Subject: ' . encabezado($asunto) . "\r\n"
        . 'Message-ID: <' . bin2hex(random_bytes(10)) . '@' . $dominio . ">\r\n"
        . "MIME-Version: 1.0\r\n"
        . 'Content-Type: multipart/mixed; boundary="' . $limite . "\"\r\n\r\n"
        . '--' . $limite . "\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($html))
        . '--' . $limite . "\r\nContent-Type: application/pdf; name=\"" . $archivo . "\"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename=\"" . $archivo . "\"\r\n\r\n"
        . chunk_split(base64_encode($pdf))
        . '--' . $limite . "--\r\n";
    $msg = preg_replace('/^\./m', '..', $msg); // por las dudas, aunque en base64 no hay líneas con punto
    fwrite($con, $msg . "\r\n.\r\n");
    $leer([250]);
    $decir('QUIT', [221]);
    fclose($con);
}
