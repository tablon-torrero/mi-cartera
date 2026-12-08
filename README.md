# Mi Cartera

App web para seguir una cartera de acciones, ETF y dividendos. Sustituye a la Excel «Cartera V5».
Se instala en el móvil y en el ordenador como una app normal.

## Qué hace

- **Resumen:** valor, ganancia, rentabilidad, XIRR, renta mensual por dividendos frente al siguiente objetivo, histórico de rentabilidad.
- **Cartera:** posiciones abiertas y cerradas, precio medio, peso. Cada empresa tiene su ficha con todos sus movimientos.
- **Movimientos:** compras, ventas, splits, dividendos, primas de opciones, ingresos y retiradas. Se pueden editar y borrar.
- **Dividendos:** este año frente al anterior, mapa por meses, reparto por empresa y simulador «¿cuándo vivo de mis dividendos?».
- **Reparto:** por sector, país, divisa, tipo, grupo o empresa, y quién suma y quién resta.
- **Ajustes:** importar la Excel, configurar los precios, copia de seguridad.
- **Modo privacidad:** el botón del ojo oculta todos los importes.

Los cálculos siguen las mismas reglas que la Excel: el precio medio no lleva comisiones, el invertido sí, las ventas se valoran al precio medio, y el cambio de divisa es el del día de cada operación.
Al importar la Excel actual, los totales cuadran al céntimo con su Dashboard.

## Acceso con PIN y enlace privado

- La app pide un **PIN de 6 dígitos** al abrirse, y otra vez tras 5 minutos en segundo plano. El candado de arriba la bloquea al momento.
- El PIN lo crea quien la usa la primera vez. En el dispositivo solo se guarda un hash del PIN, nunca el PIN.
- Tras 5 intentos fallidos, la app espera 30 segundos.
- Para olvidos: «He olvidado el PIN» borra los datos del dispositivo. Después se recuperan con el enlace privado o con una copia de seguridad.

### Datos iniciales cifrados

`public/seed.enc` contiene los datos de la Excel cifrados con AES-256-GCM, con una clave aleatoria de 256 bits.
La clave **no está en el repositorio**: va solo en el enlace privado, después del `#` (`…/mi-cartera/#activar=CLAVE`).
Lo que va después del `#` no se envía nunca al servidor. Al abrir el enlace, la app descarga `seed.enc`, lo descifra en el móvil, quita la clave de la barra de direcciones y pide crear el PIN.

Para generar unos datos nuevos y un enlace nuevo (el anterior deja de servir):

```
npm run seal -- "C:\ruta\Cartera.xlsx"
```

Después hay que subir el nuevo `public/seed.enc` a GitHub y enviar el enlace que aparece en la consola.

## Conectada a la hoja de Google

La app puede trabajar sobre una copia de la hoja «Cartera» en Google Sheets. La hoja es la fuente de verdad:

- Lo que se añade, cambia o borra en la app se escribe en la hoja (compras, ventas, dividendos, primas, empresas y datos generales).
- Lo que se cambia en la hoja aparece en la app al abrirla, al volver a ella o con el botón *Sincronizar*.
- Los precios y cambios de divisa los calcula la hoja con Google Finance.
- Las filas se reordenan por fecha al guardar, porque las fórmulas de la hoja calculan fila a fila.
- Lo que viene de la pestaña Ventas (posiciones cerradas antes) solo se puede cambiar en la hoja.
- Sin conexión, la app enseña los últimos datos pero no guarda cambios.

La app habla con la hoja a través de un pequeño programa de Apps Script, `apps-script/Code.gs`, que se instala en la hoja y se publica como aplicación web. Las instrucciones están al principio del archivo.
Solo responde a quien conozca su clave. La dirección y la clave van cifradas dentro del enlace privado:

```
npm run seal -- --sheet https://script.google.com/macros/s/…/exec --token-file C:\ruta\clave.txt
```

## Dónde están los datos

- **Conectada:** en la hoja de Google. La app guarda una copia en el dispositivo para abrir rápido.
- **Sin conectar:** **solo en el navegador del dispositivo**, sin ningún servidor. El móvil y el ordenador no se sincronizan solos: usa *Ajustes > Descargar copia* en uno y *Restaurar copia* en el otro. Descarga una copia de vez en cuando.

## Precios automáticos (gratis)

Los precios vienen de Google Finance a través de una hoja de Google propia. Se configura una sola vez:

1. En la app, entra en *Ajustes > Precios* y pulsa *Copiar texto para la hoja*.
2. Crea una hoja nueva en Google Sheets y pega el texto en la celda A1.
3. En *Archivo > Compartir > Publicar en la web*, elige esa hoja y el formato *CSV*, y pulsa *Publicar*.
4. Pega el enlace en la app y pulsa *Guardar enlace*.

A partir de ahí, la app actualiza los precios al abrirse y con el botón *Precios*.
Cuando compres una empresa nueva, vuelve a copiar el texto en la hoja para añadir su ticker.
Si una cotización no sale, puedes poner el precio a mano en la ficha de la empresa (*Editar*).

## Usarla en el ordenador (para probar)

Necesitas [Node.js](https://nodejs.org) instalado. En esta carpeta:

```
npm install
npm run dev
```

Y abre http://localhost:5173.

## Publicarla para usarla en el móvil

```
npm run build
```

Esto crea la carpeta `dist`. Súbela a cualquier alojamiento gratuito de páginas estáticas, por ejemplo Netlify, Cloudflare Pages o GitHub Pages.
La página publicada no contiene datos: cada dispositivo guarda los suyos.

Después, abre el enlace en el móvil:

- **Android (Chrome):** menú ⋮ > *Instalar aplicación* o *Añadir a pantalla de inicio*.
- **iPhone (Safari):** botón Compartir > *Añadir a pantalla de inicio*.

## Pruebas

```
npm test
```

Para comprobar también la importación con la Excel real:

```
$env:CARTERA_XLSX="C:\ruta\Cartera.xlsx"; npm test
```
