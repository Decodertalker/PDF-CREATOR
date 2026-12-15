# Taller PDF

Editor de archivos PDF que funciona en el navegador. Los archivos no se suben a ningún servidor.

## Funciones
- Unir, separar, reordenar, girar, duplicar y eliminar páginas
- Corregir texto existente, agregar texto, imágenes y firma
- Resaltar, tapar y dibujar
- Exportar a PDF, PNG o JPG, y convertir imágenes a PDF

## Publicar en GitHub Pages
1. Crea un repositorio nuevo en GitHub.
2. Pulsa **Add file → Upload files** y arrastra el contenido de esta carpeta (no la carpeta en sí).
3. Comprueba que exista `.github/workflows/pages.yml`. Si tu computadora no subió la carpeta oculta `.github`, usa **Add file → Create new file**, escribe esa ruta como nombre y pega el contenido.
4. En **Settings → Pages → Build and deployment**, en **Source** elige **GitHub Actions**.
5. En la pestaña **Actions**, abre «Publicar en GitHub Pages» y pulsa **Run workflow**. Después se publica solo con cada cambio en `main`.
6. La app estará en `https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

## Probar en tu computadora
Abre `index.html` en el navegador.

## Librerías
En `vendor/`: PDF.js (Apache 2.0), pdf-lib (MIT) y JSZip (MIT), con sus licencias.

## Limitaciones
- «Corregir texto» y «Tapar» cubren el original, pero el texto anterior sigue dentro del archivo. No sirven para ocultar datos confidenciales.
- La letra corregida usa Helvetica, Times o Courier.
- No abre PDF con contraseña. Los marcadores y los campos de formulario pueden perderse.
