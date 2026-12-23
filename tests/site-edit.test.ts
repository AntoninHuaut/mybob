import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBoundary,
  addSurface,
  boundaryType,
  deleteBoundary,
  deleteSurface,
  moveSitePoint,
  pickSite,
  resize,
  setPlot,
  TERRACE_HEIGHT,
  updateBoundary,
  updatePlot,
  updateSurface,
} from '../src/model/siteEdit';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2 } from '../src/model/types';

const square = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

function house(): HouseProject {
  const project = emptyHouse('test');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.2,
  );
  return { ...project, levels: [ground] };
}

const plotted = () => setPlot(house(), square(-5, -5, 15, 12));

test('drawing the plot creates a flat, valid exterior on a house without one', () => {
  const project = plotted();
  assert.deepEqual(project.site, { elevation: 0, notes: [], boundary: square(-5, -5, 15, 12) });
  validateProject(project);
  const redrawn = setPlot(updatePlot(project, { elevation: -0.2 }), square(-6, -6, 16, 13));
  assert.equal(redrawn.site!.elevation, -0.2);
  assert.deepEqual(redrawn.site!.boundary, square(-6, -6, 16, 13));
});

test('the plot must hold the house and every access, and have a simple outline', () => {
  assert.throws(() => setPlot(house(), square(1, 1, 15, 12)), /maison doit rester/);
  assert.throws(
    () =>
      setPlot(house(), [
        [-5, -5],
        [15, 12],
        [15, -5],
        [-5, 12],
      ]),
    /trois angles/,
  );
  const withPath = addSurface(plotted(), 'path', square(10, 0, 14, 2), 'allee');
  assert.throws(() => setPlot(withPath, square(-5, -5, 12, 12)), /surface doit rester/);
  assert.throws(() => addSurface(plotted(), 'gravel', square(10, 0, 20, 2), 'g'), /surface/);
  assert.throws(
    () =>
      addBoundary(
        plotted(),
        'hedge',
        [
          [0, -5],
          [0, -9],
        ],
        'h',
      ),
    /limite doit rester/,
  );
});

test('surfaces are typed, a terrace gets a height, and each edit stays valid', () => {
  let project = addSurface(plotted(), 'terrace', square(8, 1, 11, 4), 'terrasse');
  assert.equal(project.site!.surfaces![0].height, TERRACE_HEIGHT);
  project = updateSurface(project, 'terrasse', { height: 0.4, width: 4 });
  assert.equal(project.site!.surfaces![0].height, 0.4);
  assert.deepEqual(project.site!.surfaces![0].polygon, square(8, 1, 12, 4));
  project = updateSurface(project, 'terrasse', { finish: 'wood' });
  assert.equal(project.site!.surfaces![0].finish, 'wood');
  validateProject(project);
  assert.equal(
    updateSurface(project, 'terrasse', { finish: null }).site!.surfaces![0].finish,
    undefined,
  );
  project = updateSurface(project, 'terrasse', { kind: 'gravel' });
  assert.equal(project.site!.surfaces![0].height, undefined);
  assert.equal(project.site!.surfaces![0].finish, undefined);
  assert.throws(() => updateSurface(project, 'terrasse', { kind: 'terrace', height: 2 }), /150 cm/);
  project = deleteSurface(project, 'terrasse');
  assert.equal(project.site!.surfaces, undefined);
});

test('a fence keeps its colour between kinds that have one, and exterior options can be cleared', () => {
  const line: Point2[] = [
    [-4.9, -4.9],
    [14.9, -4.9],
  ];
  let project = addBoundary(plotted(), 'fence-chain-link', line, 'cloture');
  project = updateBoundary(project, 'cloture', { color: '#2f4a34' });
  project = updateBoundary(project, 'cloture', { type: 'gate-slats' });
  assert.equal(project.site!.boundaries![0].color, '#2f4a34');
  validateProject(project);
  project = updateBoundary(project, 'cloture', { type: 'hedge' });
  assert.equal(project.site!.boundaries![0].color, undefined);
  assert.throws(() => updateBoundary(project, 'cloture', { color: '#2f4a34' }), /couleur/);
  project = updatePlot(project, { gutterColor: '#d2c4a4', shutterColor: '#ffffff' });
  validateProject(project);
  assert.equal(updatePlot(project, { shutterColor: '' }).site!.shutterColor, undefined);
  project.site!.boundaries![0].color = '#2f4a34';
  assert.throws(() => validateProject(project), /couleur/);
});

test('limits carry their type, height and thickness; a gate has two posts', () => {
  const line: Point2[] = [
    [-4.9, -4.9],
    [14.9, -4.9],
    [14.9, 11.9],
  ];
  let project = addBoundary(plotted(), 'fence-slats', line, 'cloture');
  assert.deepEqual(project.site!.boundaries![0], {
    id: 'cloture',
    kind: 'fence',
    points: line,
    height: 1.5,
    infill: 'slats',
  });
  project = updateBoundary(project, 'cloture', { type: 'wall', height: 2, thickness: 0.25 });
  assert.deepEqual(project.site!.boundaries![0], {
    id: 'cloture',
    kind: 'wall',
    points: line,
    height: 2,
    thickness: 0.25,
  });
  project = updateBoundary(project, 'cloture', { thickness: null, type: 'gate' });
  assert.equal(project.site!.boundaries![0].points.length, 2);
  assert.equal(project.site!.boundaries![0].thickness, undefined);
  validateProject(project);
  assert.throws(() => updateBoundary(project, 'cloture', { height: 5 }), /400 cm/);
  assert.throws(() => addBoundary(plotted(), 'gate', line, 'portail'), /exactement deux points/);
  assert.equal(deleteBoundary(project, 'cloture').site!.boundaries, undefined);
});

test('façade and roof colours are set and reset on the plot', () => {
  let project = updatePlot(plotted(), { facadeColor: '#aabbcc', roofColor: '#112233' });
  assert.equal(project.site!.facadeColor, '#aabbcc');
  project = updatePlot(project, { roofColor: '' });
  assert.equal(project.site!.roofColor, undefined);
  assert.throws(() => updatePlot(project, { facadeColor: 'rouge' }), /Couleur/);
  assert.throws(() => updatePlot(house(), { facadeColor: '#aabbcc' }), /terrain/);
});

test('the declared area is set, cleared, and must be positive', () => {
  let project = updatePlot(plotted(), { declaredArea: 496 });
  assert.equal(project.site!.declaredArea, 496);
  validateProject(project);
  project = updatePlot(project, { declaredArea: null });
  assert.equal('declaredArea' in project.site!, false);
  assert.throws(() => updatePlot(project, { declaredArea: 0 }), /surface déclarée/);
});

test('a gate may have slats, like a fence', () => {
  const posts: Point2[] = [
    [-4.9, 2],
    [-4.9, 3],
  ];
  const project = addBoundary(plotted(), 'gate-slats', posts, 'portail');
  assert.deepEqual(project.site!.boundaries![0], {
    id: 'portail',
    kind: 'gate',
    points: posts,
    height: 1.5,
    infill: 'slats',
  });
  validateProject(project);
  assert.equal(boundaryType(project.site!.boundaries![0]), 'gate-slats');
  assert.equal(
    updateBoundary(project, 'portail', { type: 'gate' }).site!.boundaries![0].infill,
    undefined,
  );
  // Retyped from a longer line, a slatted gate keeps its first two points as posts.
  const fence = addBoundary(plotted(), 'fence', [...posts, [-4, 3]], 'cloture');
  assert.equal(
    updateBoundary(fence, 'cloture', { type: 'gate-slats' }).site!.boundaries![0].points.length,
    2,
  );
});

test('resizing stretches from the top-left corner', () => {
  assert.deepEqual(resize(square(1, 2, 3, 6), 4, 2), square(1, 2, 5, 4));
  assert.throws(() => resize(square(0, 0, 1, 1), 0), /10 cm/);
});

test('a click picks a limit first, then the topmost surface, then the plot', () => {
  let project = addSurface(plotted(), 'lawn', square(9, 0, 14, 10), 'pelouse');
  project = addSurface(project, 'path', square(10, 2, 12, 4), 'allee');
  project = addBoundary(
    project,
    'hedge',
    [
      [9, 6],
      [14, 6],
    ],
    'haie',
  );
  const pick = (at: Point2) => pickSite(project.site, at, 0.1);
  assert.deepEqual(pick([11, 3]), { kind: 'surface', id: 'allee' });
  assert.deepEqual(pick([13, 1]), { kind: 'surface', id: 'pelouse' });
  assert.deepEqual(pick([11, 6.2]), { kind: 'boundary', id: 'haie' });
  assert.deepEqual(pick([-4, 11]), { kind: 'plot' });
  assert.equal(pick([30, 30]), undefined);
  const moved = moveSitePoint(project, { kind: 'boundary', id: 'haie' }, 1, [14, 7]);
  assert.deepEqual(moved.site!.boundaries![0].points[1], [14, 7]);
});
