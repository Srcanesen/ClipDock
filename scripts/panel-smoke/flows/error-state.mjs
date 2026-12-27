import { expectEqual, expectIncludes, startPanel } from './helpers.mjs';

export default {
  id: 'error-state',
  title: 'When the host stops the panel shows its error state',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('when Resolve is gone the panel shows its error state', async () => {
      const stopped = await ctx.stopHost();
      expectEqual('test project deleted before host stop', true, stopped.projectDeleted);
      expectEqual('host stopped', true, stopped.hostStopped);
      await driver.waitFor(`document.querySelector('#refresh-btn')?.disabled === false`, { equals: true, timeoutMs: 15000, label: 'refresh button enabled after host stop' });
      await driver.click('#refresh-btn');
      await driver.waitFor(`document.body && document.body.dataset.phase === 'bridge-error'`, { equals: true, timeoutMs: 15000, label: 'panel error phase' });
      const state = await driver.state();
      expectEqual('error phase', 'bridge-error', state.phase);
      expectEqual('bridge state label', 'Not connected', state.bridgeState);
      expectEqual('project label', 'No project open', state.project);
      expectEqual('timeline label', 'No timeline', state.timeline);
      expectEqual('refresh hint', "ClipDock can't reach Resolve. Keep Resolve open, then click Retry. Downloads still work.", state.refreshHint);
      expectIncludes('error message mentions Resolve', 'Resolve', state.message);
      return {
        expected: { phase: 'bridge-error', bridgeState: 'Not connected', project: 'No project open', timeline: 'No timeline', refreshHint: "ClipDock can't reach Resolve. Keep Resolve open, then click Retry. Downloads still work." },
        actual: { phase: state.phase, bridgeState: state.bridgeState, project: state.project, timeline: state.timeline, refreshHint: state.refreshHint, message: state.message },
        screenshot: await ctx.screenshot('02-error-state.png'),
      };
    });
  },
};
