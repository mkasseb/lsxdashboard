// Starts the NBM refresh on GitHub on time. GitHub's own schedule skips most of its hourly runs.
//
// This runs as a small Cloudflare Worker, separate from the site. It is pasted into the Cloudflare
// dashboard by hand, so an edit here changes nothing until it is pasted again. Setup: docs/nbm.md.
//
//   Cron trigger (UTC):  10 3-5,8-11,14-17,20-23 * * *
//   Secret:              GITHUB_TOKEN, a fine-grained token for this repository with only Actions: write

export const CRON = '10 3-5,8-11,14-17,20-23 * * *';
const URL_ = 'https://api.github.com/repos/mkasseb/lsxdashboard/actions/workflows/nbm-refresh.yml/dispatches';
const TRIES = 3, WAIT = 20000;

export async function start(token, request = fetch, sleep = ms => new Promise(done => setTimeout(done, ms))) {
  if (!token) throw new Error('GITHUB_TOKEN is not set on this Worker');
  for (let attempt = 1; ; attempt++) {
    let problem, final = false;
    try {
      const reply = await request(URL_, {
        method: 'POST',
        // A redirect would mean the repository moved: say so rather than follow it with the token.
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'nbm-scheduler',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ref: 'main', inputs: { scheduled: 'true' } })
      });
      if (reply.ok) return reply.status;
      problem = 'GitHub answered ' + reply.status + ': ' + (await reply.text()).slice(0, 300);
      final = reply.status < 500;  // An expired token or a wrong name will not fix itself in 20 seconds.
    } catch (error) {
      problem = 'Could not reach GitHub: ' + error.message;
    }
    // Throwing marks the run as failed in Cloudflare's cron history.
    if (final || attempt === TRIES) throw new Error(problem);
    await sleep(WAIT);
  }
}

export default {
  async scheduled(event, env) {
    console.log('NBM refresh started, GitHub answered ' + await start(env.GITHUB_TOKEN));
  }
};
