// Packages Folio for Windows (x64) into dist/Folio-win32-x64.
// Works on Windows, macOS and Linux; no Wine needed.
const path = require('path');
const {packager} = require('@electron/packager');

const root = path.join(__dirname, '..');
packager({
  dir: root,
  out: path.join(root, 'dist'),
  overwrite: true,
  platform: 'win32',
  arch: 'x64',
  name: 'Folio',
  executableName: 'Folio',
  icon: path.join(root, 'build', 'icon.ico'),
  asar: true,
  appCopyright: 'Folio PDF reader',
  win32metadata: {CompanyName: 'Folio', FileDescription: 'Folio PDF reader', ProductName: 'Folio', InternalName: 'Folio', OriginalFilename: 'Folio.exe'},
  ignore: [/^\/scripts($|\/)/, /^\/installer($|\/)/, /^\/docs($|\/)/, /^\/dist($|\/)/, /^\/README\.md$/, /^\/\.git/, /\.map$/]
}).then(out => console.log('Packaged to', out.join(', '))).catch(e => { console.error(e); process.exit(1); });
