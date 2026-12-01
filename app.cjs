// Startfil för webbhotell med CloudLinux / Phusion Passenger.
// Passenger laddar en CommonJS-fil direkt och fångar upp server.listen() automatiskt.
import('./server/index.mjs')
  .then(mod => mod.startServer())
  .catch(err => {
    console.error('Kunde inte starta PPM snabbregistrering:', err);
    process.exit(1);
  });
