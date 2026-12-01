const apiHandler = require('../lib/api-handler');

module.exports = function handler(req, res) {
  const rawPath = req.query && req.query.path;
  const pathParts = Array.isArray(rawPath)
    ? rawPath
    : typeof rawPath === 'string' && rawPath.length
      ? rawPath.split('/').filter(Boolean)
      : [];

  req.query = {
    ...(req.query || {}),
    slug: pathParts
  };

  return apiHandler(req, res);
};
