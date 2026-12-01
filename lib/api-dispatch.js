const apiHandler=require('./api-handler');
module.exports=function createRoute(parts){return function routeHandler(req,res){const resolved=parts.map(part=>typeof part==='function'?String(part(req)):part);req.query={...(req.query||{}),slug:resolved};return apiHandler(req,res);};};
