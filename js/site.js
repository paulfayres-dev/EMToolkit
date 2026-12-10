// Where the toolkit lives on the web, for links it hands out (invite links).
// Leave SITE_URL_OVERRIDE empty and links point at the folder the page was
// served from: on a site served at the root of its domain (Cloudflare Pages
// with a custom domain, for example) that is just location.origin + '/'.
// Set it (for example 'https://emtoolkit.example.org/') only to send people
// somewhere other than the address the inviter is using.
import { siteBase } from './accountlib.js';

export const SITE_URL_OVERRIDE = '';
export const SITE_URL = (SITE_URL_OVERRIDE || (typeof location !== 'undefined' ? siteBase(location.href) : '')).replace(/\/?$/, '/');
