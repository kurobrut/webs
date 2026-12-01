const apiHandler = require('../lib/api-handler');

function getPathParts(req) {
  let value = req.query && req.query.path;

  // The rewrite normally supplies ?path=..., but also support direct
  // /api/... invocation so the function remains diagnosable without it.
  if (value == null || value === '') {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname || '';
    if (pathname.startsWith('/api/')) value = pathname.slice('/api/'.length);
    else value = '';
  }

  const parts = Array.isArray(value) ? value : String(value).split('/');
  return parts
    .filter((part) => part !== '')
    .map((part) => {
      try { return decodeURIComponent(String(part)); }
      catch { return String(part); }
    });
}

module.exports = function handler(req, res) {
  req.query = {
    ...(req.query || {}),
    slug: getPathParts(req)
  };

  return apiHandler(req, res);
};
