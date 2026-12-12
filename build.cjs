const fs = require('node:fs');
fs.rmSync('www', {recursive:true, force:true});
fs.mkdirSync('www', {recursive:true});
fs.mkdirSync('assets', {recursive:true});
for (const name of ['index.html','manifest.json','icon.png','stamp.png','icon-192.png','icon-512.png']) fs.copyFileSync(name, 'www/'+name);
for (const name of ['icon.png','icon-only.png']) fs.copyFileSync(name, 'assets/'+name);


// Bundle UI dependencies locally for APK builds; web source retains CDN fallback.
if (fs.existsSync('node_modules/bootstrap/dist/js/bootstrap.bundle.min.js')) {
  fs.mkdirSync('www/vendor', {recursive:true});
  fs.cpSync('node_modules/@fortawesome/fontawesome-free/css', 'www/vendor/css', {recursive:true});
  fs.cpSync('node_modules/@fortawesome/fontawesome-free/webfonts', 'www/vendor/webfonts', {recursive:true});
  for (const [src,dest] of [['bootstrap/dist/css/bootstrap.min.css','bootstrap.min.css'],['bootstrap/dist/js/bootstrap.bundle.min.js','bootstrap.bundle.min.js'],['chart.js/dist/chart.umd.js','chart.umd.js']]) fs.copyFileSync('node_modules/'+src,'www/vendor/'+dest);
  const html=fs.readFileSync('www/index.html','utf8').replace('https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css','vendor/bootstrap.min.css').replace('https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/js/bootstrap.bundle.min.js','vendor/bootstrap.bundle.min.js').replace('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css','vendor/css/all.min.css').replace('https://cdn.jsdelivr.net/npm/chart.js','vendor/chart.umd.js');
  fs.writeFileSync('www/index.html',html);
}
