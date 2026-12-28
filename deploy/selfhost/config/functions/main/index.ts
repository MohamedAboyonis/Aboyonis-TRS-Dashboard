// Edge Runtime main service: routes /<name> to one of the two app functions and nothing else.
// Each function checks the caller's token itself (verify_jwt = false, the same as on Supabase Cloud).
// Only the variables the functions read are passed on to them.
const ALLOWED = new Set(['ops-sync', 'ops-admin']);
const PASS = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'NPM_CONFIG_REGISTRY'];

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const name = url.pathname.split('/')[1] || '';
  if (name === '_health') return new Response('ok');
  if (!ALLOWED.has(name)) return Response.json({ error: 'not-found' }, { status: 404 });
  try {
    const envVars = PASS.filter((k) => Deno.env.get(k) !== undefined).map((k) => [k, Deno.env.get(k)!]);
    // @ts-ignore EdgeRuntime is provided by the runtime
    const worker = await EdgeRuntime.userWorkers.create({
      servicePath: `/home/deno/functions/${name}`,
      memoryLimitMb: 256,
      workerTimeoutMs: 5 * 60 * 1000,
      noModuleCache: false,
      envVars,
      forceCreate: false,
      cpuTimeSoftLimitMs: 10000,
      cpuTimeHardLimitMs: 20000,
    });
    return await worker.fetch(req);
  } catch (e) {
    console.error(`function ${name} failed:`, e);
    return Response.json({ error: 'function-failed' }, { status: 500 });
  }
});
