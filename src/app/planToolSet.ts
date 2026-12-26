import { planHint, siteHint } from '../ui/planHint';
import {
  endPlacing,
  placingFurniture,
  placingPointer,
  renderPlacing,
  syncPlacing,
} from './furniturePlacing';
import { flueTool, renderFlueEditing, syncFlueEditing } from './flueEditing';
import { lightTool, renderLightEditing, syncLightEditing } from './lightEditing';
import {
  passagePointer,
  passageToolActive,
  renderPassageTool,
  setPassageTool,
  syncPassageTool,
} from './passageTool';
import { planEditBarOpen, siteEditOpen } from './planEditing';
import {
  endLinking,
  linkingPlate,
  linkingPointer,
  renderLinking,
  syncLinking,
} from './plateLinking';
import {
  armedPlacing,
  armPlacing,
  renderPlanSelection,
  selectionHint,
  selectionPointer,
  syncPlanSelection,
} from './planSelection';
import { planTools } from './planTools';
import {
  renderTracing,
  setTracingTool,
  syncTracing,
  tracingKey,
  tracingPointer,
  tracingStep,
  tracingToolActive,
} from './planTracing';
import type { PointTool } from './pointTool';
import {
  renderRoofEditing,
  roofHintState,
  roofKey,
  roofPointer,
  roofToolActive,
  setRoofTool,
  syncRoofEditing,
} from './roofEditing';
import {
  renderSiteEdit,
  restSiteTool,
  siteHintState,
  sitePointer,
  siteTool,
  syncSiteEdit,
} from './siteEditing';
import { app } from './state';
import {
  render as renderWallDraft,
  startWallTool,
  stopWallTool,
  wallHint,
  wallPointer,
  wallToolActive,
} from './wallDrawing';

/** What the drivers of « Conduit » and the ceiling lights have in common. */
const pointDriver = (name: 'flue' | 'light', tool: () => PointTool) => ({
  name,
  pointer: (...args: Parameters<PointTool['pointer']>) => tool().pointer(...args),
  isActive: () => planEditBarOpen() && tool().active,
  drawing: true,
  renderWhenIdle: true,
  tools: [name],
  arm: () => tool().setActive(true),
  putDown: () => tool().setActive(false),
  armed: () => (tool().active ? name : undefined),
  hint: () => planHint({ tool: name }),
  key: (event: KeyboardEvent) => tool().key(event),
});

/** Declares the Plan tools to the registry; the order is the order they sync in. */
export function registerPlanTools() {
  const noPointer = { pointer: () => false, sync() {}, render() {} };
  planTools.register(
    // The viewer measures and picks the destination itself.
    {
      ...noPointer,
      name: 'measure',
      isActive: () => app.viewer.measureMode,
      end: () => app.viewer.setMeasureMode(false),
    },
    {
      ...noPointer,
      name: 'go-to',
      isActive: () => app.viewer.goToMode,
      end: () => app.viewer.setGoToMode(false),
    },
    {
      name: 'placing',
      pointer: placingPointer,
      sync: syncPlacing,
      render: renderPlacing,
      isActive: placingFurniture,
      end: endPlacing,
      drawing: true,
    },
    {
      name: 'linking',
      pointer: linkingPointer,
      sync: syncLinking,
      render: renderLinking,
      isActive: linkingPlate,
      end: endLinking,
      drawing: true,
    },
    {
      name: 'passage',
      pointer: passagePointer,
      sync: syncPassageTool,
      render: renderPassageTool,
      isActive: () => passageToolActive(),
      end: () => setPassageTool(false),
      drawing: true,
    },
    {
      name: 'site',
      pointer: sitePointer,
      sync: syncSiteEdit,
      render: renderSiteEdit,
      isActive: siteEditOpen,
      hint: () => siteHint(siteHintState()),
      isResting: () => siteTool() === 'select',
      putDown: restSiteTool,
    },
    {
      name: 'wall',
      pointer: wallPointer,
      sync: renderWallDraft,
      render: renderWallDraft,
      isActive: () => planEditBarOpen() && wallToolActive(),
      drawing: true,
      tools: ['wall'],
      // Chosen again, it keeps the draft begun.
      arm: () => void (wallToolActive() || startWallTool()),
      putDown: stopWallTool,
      armed: () => (wallToolActive() ? 'wall' : undefined),
      button: '#wall-tool',
      hint: wallHint,
    },
    {
      name: 'selection',
      pointer: selectionPointer,
      sync: syncPlanSelection,
      render: renderPlanSelection,
      isActive: () => planEditBarOpen() && !planTools.drawingActive(),
      renderWhenIdle: true,
      tools: ['select', 'door', 'window', 'stair'],
      arm: armPlacing,
      putDown: () => armPlacing('select'),
      armed: armedPlacing,
      hint: selectionHint,
    },
    {
      name: 'roof',
      pointer: roofPointer,
      sync: syncRoofEditing,
      render: renderRoofEditing,
      isActive: () => planEditBarOpen() && roofToolActive(),
      drawing: true,
      tools: ['roof'],
      arm: () => setRoofTool(true),
      putDown: () => setRoofTool(false),
      armed: () => (roofToolActive() ? 'roof' : undefined),
      button: '#roof-tool',
      hint: () => planHint({ tool: 'roof', roof: roofHintState() }),
      key: roofKey,
    },
    {
      ...pointDriver('flue', () => flueTool),
      sync: syncFlueEditing,
      render: renderFlueEditing,
      button: '#flue-tool',
    },
    {
      name: 'trace',
      pointer: tracingPointer,
      sync: syncTracing,
      render: renderTracing,
      isActive: () => planEditBarOpen() && tracingToolActive(),
      drawing: true,
      renderWhenIdle: true,
      tools: ['trace'],
      arm: () => setTracingTool(true),
      putDown: () => setTracingTool(false),
      armed: () => (tracingToolActive() ? 'trace' : undefined),
      button: '#trace-tool',
      hint: () => planHint({ tool: 'trace', tracing: tracingStep() }),
      key: tracingKey,
    },
    {
      ...pointDriver('light', () => lightTool),
      sync: syncLightEditing,
      render: renderLightEditing,
    },
  );
}
