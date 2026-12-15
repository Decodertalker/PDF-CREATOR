# Taller PSD

Visor, editor y convertidor de archivos PSD que funciona en el navegador. Los archivos no se suben a ningún servidor.

## Funciones
- Abrir PSD, PSB, PNG, JPG, WebP y GIF
- Capas: visibilidad, orden, opacidad, modo de fusión, duplicar y eliminar
- Texto, imágenes y capas de color
- Mover, escalar, rotar, voltear, recortar y redimensionar
- Exportar a PSD, PNG, JPG y WebP

## Publicar en GitHub Pages
1. Crea un repositorio nuevo en GitHub.
2. Pulsa **Add file → Upload files** y arrastra el contenido de esta carpeta (no la carpeta en sí).
3. En **Settings → Pages**, elige **Deploy from a branch**, rama `main`, carpeta `/ (root)`, y guarda.
4. En unos minutos la app estará en `https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

## Probar en tu computadora
Abre `index.html` en el navegador.

## Estructura
| Archivo | Contenido |
|---|---|
| `index.html` | Interfaz |
| `css/estilos.css` | Colores, diseño y animaciones |
| `js/app.js` | Lógica del editor |
| `vendor/ag-psd.js` | Lectura y escritura de PSD ([ag-psd](https://github.com/Agamnentzar/ag-psd), licencia MIT) |

## Limitaciones
No se dibujan los efectos de capa ni las capas de ajuste. Editar un texto de un PSD lo convierte a un solo estilo. Máximo 40 megapíxeles.
