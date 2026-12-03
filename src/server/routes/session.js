// "Pages behind a login":
//   GET  /api/session           -> { loginOpen, loginUrl, sites, browser }
//   POST /api/session/login     -> open the sign-in window at { url }
//   POST /api/session/done      -> "I'm signed in": save the login, close the window
//   POST /api/session/close     -> Cancel: close the window without listing the site
//   POST /api/session/signout   -> delete the profile (every login)
import { Router } from 'express';
import { startLogin, finishLogin, stopLogin, sessionStatus, signOutAll } from '../../browser/index.js';

export const sessionRoutes = Router();

sessionRoutes.get('/session', async (req, res) => res.json(await sessionStatus()));

sessionRoutes.post('/session/login', async (req, res) => {
  try {
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'Enter the address of the site to sign in to.' });
    await startLogin(url);
    res.json(await sessionStatus());
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

sessionRoutes.post('/session/done', async (req, res) => {
  await finishLogin();
  res.json(await sessionStatus());
});

sessionRoutes.post('/session/close', async (req, res) => {
  await stopLogin({ cancel: true });
  res.json(await sessionStatus());
});

sessionRoutes.post('/session/signout', async (req, res) => {
  try {
    await signOutAll();
    res.json(await sessionStatus());
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
