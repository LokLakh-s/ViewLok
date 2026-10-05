// macOS: the app's menu in the menu bar. A Mac app without one has no Cmd+Q, and without an Edit menu no Cmd+C
// nor Cmd+V in its text fields (the search, the sign-in). Elsewhere the window has no menu: nothing to steal the
// player's keys, no developer tools for the members.

const { app, Menu, shell } = require('electron');
const site = require('./site');

const say = (fr, en) => (app.getLocale().startsWith('fr') ? fr : en);

/** `change`: asks for another server (setup.js). */
function install(change) {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  app.setAboutPanelOptions({ applicationName: 'ViewLok', applicationVersion: app.getVersion(), version: '' });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'ViewLok',
      submenu: [
        { role: 'about', label: say('À propos de ViewLok', 'About ViewLok') },
        { type: 'separator' },
        ...(site.chosen ? [{ label: say('Changer de serveur…', 'Change Server…'), click: change }, { type: 'separator' }] : []),
        { role: 'services', label: say('Services', 'Services') },
        { type: 'separator' },
        { role: 'hide', label: say('Masquer ViewLok', 'Hide ViewLok') },
        { role: 'hideOthers', label: say('Masquer les autres', 'Hide Others') },
        { role: 'unhide', label: say('Tout afficher', 'Show All') },
        { type: 'separator' },
        { role: 'quit', label: say('Quitter ViewLok', 'Quit ViewLok') },
      ],
    },
    {
      label: say('Édition', 'Edit'),
      submenu: [
        { role: 'undo', label: say('Annuler', 'Undo') },
        { role: 'redo', label: say('Rétablir', 'Redo') },
        { type: 'separator' },
        { role: 'cut', label: say('Couper', 'Cut') },
        { role: 'copy', label: say('Copier', 'Copy') },
        { role: 'paste', label: say('Coller', 'Paste') },
        { role: 'selectAll', label: say('Tout sélectionner', 'Select All') },
      ],
    },
    {
      label: say('Présentation', 'View'),
      submenu: [
        { role: 'reload', label: say('Recharger la page', 'Reload') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: say('Plein écran', 'Full Screen') },
      ],
    },
    {
      label: say('Fenêtre', 'Window'),
      submenu: [
        { role: 'minimize', label: say('Placer dans le Dock', 'Minimize') },
        { role: 'zoom', label: say('Réduire/agrandir', 'Zoom') },
        { role: 'close', label: say('Fermer la fenêtre', 'Close Window') },
        { type: 'separator' },
        { role: 'front', label: say('Tout ramener au premier plan', 'Bring All to Front') },
      ],
    },
    {
      role: 'help',
      label: say('Aide', 'Help'),
      submenu: [
        { label: say('Ouvrir ViewLok dans le navigateur', 'Open ViewLok in the browser'), click: () => { if (site.start()) void shell.openExternal(site.start()); } },
      ],
    },
  ]));
}

module.exports = { install };
