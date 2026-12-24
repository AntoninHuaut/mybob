import { placingFurniture, placingPointer, renderPlacing, syncPlacing } from './furniturePlacing';
import { flueTool, renderFlueEditing, syncFlueEditing } from './flueEditing';
import { lightTool, renderLightEditing, syncLightEditing } from './lightEditing';
import {
  passagePointer,
  passageToolActive,
  renderPassageTool,
  syncPassageTool,
} from './passageTool';
import { planEditBarOpen } from './planEditBar';
import { linkingPlate, linkingPointer, renderLinking, syncLinking } from './plateLinking';
import { renderPlanSelection, selectionPointer, syncPlanSelection } from './planSelection';
import { planTools } from './planTools';
import { renderTracing, syncTracing, tracingPointer, tracingToolActive } from './planTracing';
import { renderRoofEditing, roofPointer, roofToolActive, syncRoofEditing } from './roofEditing';
import { renderSiteEdit, siteEditOpen, sitePointer, syncSiteEdit } from './siteEditing';
import { render as renderWallDraft, wallPointer, wallToolActive } from './wallDrawing';

/** Declares the Plan tools to the registry; the order is the order they sync in. */
export function registerPlanTools() {
  planTools.register(
    {
      name: 'placing',
      pointer: placingPointer,
      sync: syncPlacing,
      render: renderPlacing,
      isActive: placingFurniture,
      drawing: true,
    },
    {
      name: 'linking',
      pointer: linkingPointer,
      sync: syncLinking,
      render: renderLinking,
      isActive: linkingPlate,
      drawing: true,
    },
    {
      name: 'passage',
      pointer: passagePointer,
      sync: syncPassageTool,
      render: renderPassageTool,
      isActive: () => passageToolActive(),
      drawing: true,
    },
    {
      name: 'site',
      pointer: sitePointer,
      sync: syncSiteEdit,
      render: renderSiteEdit,
      isActive: () => !planEditBarOpen() && siteEditOpen(),
    },
    {
      name: 'wall',
      pointer: wallPointer,
      sync: renderWallDraft,
      render: renderWallDraft,
      isActive: () => planEditBarOpen() && wallToolActive(),
      drawing: true,
    },
    {
      name: 'selection',
      pointer: selectionPointer,
      sync: syncPlanSelection,
      render: renderPlanSelection,
      isActive: () => planEditBarOpen() && !planTools.drawingActive(),
      renderWhenIdle: true,
    },
    {
      name: 'roof',
      pointer: roofPointer,
      sync: syncRoofEditing,
      render: renderRoofEditing,
      isActive: () => planEditBarOpen() && roofToolActive(),
      drawing: true,
    },
    {
      name: 'flue',
      pointer: (...args) => flueTool.pointer(...args),
      sync: syncFlueEditing,
      render: renderFlueEditing,
      isActive: () => planEditBarOpen() && flueTool.active,
      drawing: true,
      renderWhenIdle: true,
    },
    {
      name: 'trace',
      pointer: tracingPointer,
      sync: syncTracing,
      render: renderTracing,
      isActive: () => planEditBarOpen() && tracingToolActive(),
      drawing: true,
      renderWhenIdle: true,
    },
    {
      name: 'light',
      pointer: (...args) => lightTool.pointer(...args),
      sync: syncLightEditing,
      render: renderLightEditing,
      isActive: () => planEditBarOpen() && lightTool.active,
      drawing: true,
      renderWhenIdle: true,
    },
  );
}
