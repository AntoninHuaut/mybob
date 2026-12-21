import { fluePointer, flueToolActive, renderFlueEditing, syncFlueEditing } from './flueEditing';
import {
  passagePointer,
  passageToolActive,
  renderPassageTool,
  syncPassageTool,
} from './passageTool';
import { planEditBarOpen } from './planEditBar';
import { renderPlanSelection, selectionPointer, syncPlanSelection } from './planSelection';
import { planTools } from './planTools';
import { renderRoofEditing, roofPointer, roofToolActive, syncRoofEditing } from './roofEditing';
import { renderSiteEdit, siteEditOpen, sitePointer, syncSiteEdit } from './siteEditing';
import { render as renderWallDraft, wallPointer, wallToolActive } from './wallDrawing';

/** Declares the six Plan tools to the registry; the order is the order they sync in. */
export function registerPlanTools() {
  planTools.register(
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
      pointer: fluePointer,
      sync: syncFlueEditing,
      render: renderFlueEditing,
      isActive: () => planEditBarOpen() && flueToolActive(),
      drawing: true,
      renderWhenIdle: true,
    },
  );
}
