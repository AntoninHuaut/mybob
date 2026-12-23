import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { ProjectValidationError, validateProject } from '../src/model/validate';
import type { HouseProject } from '../src/model/types';
import { pointInOrOnPolygon, polygonInsidePolygon } from '../src/model/geometry';
import type { Point2 } from '../src/model/types';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';

const original = JSON.parse(
  await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
) as HouseProject;
const expectInvalid = (mutate: (project: HouseProject) => void, message: RegExp) => {
  const input = structuredClone(original);
  mutate(input);
  assert.throws(
    () => validateProject(input),
    (error) => error instanceof ProjectValidationError && message.test(error.message),
  );
};

test('import rejects crossing and repeated edges in level and room outlines', () => {
  const crossed: Point2[] = [
    [0, 0],
    [6, 6],
    [0, 6],
    [4, 0],
  ];
  expectInvalid((p) => {
    p.levels[0].outline = crossed;
    p.levels[0].rooms = [];
    p.levels[0].walls = [];
    p.levels[0].spawn.position = [2, 5];
  }, /Contour de niveau/);
  expectInvalid((p) => {
    p.levels[0].rooms[0].polygon = crossed;
    p.levels[0].rooms[0].label = [2, 5];
    p.levels[0].rooms[0].viewpoint = [2, 5];
  }, /Pièce invalide/);
  expectInvalid((p) => {
    p.levels[0].outline.splice(1, 0, p.levels[0].outline[0]);
  }, /Contour de niveau/);
  // Valid collinear subdivisions of an edge remain accepted.
  const valid = structuredClone(original);
  const [a, b] = valid.levels[0].outline;
  valid.levels[0].outline.splice(1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  assert.doesNotThrow(() => validateProject(valid));
});

test('import rejects openings smaller than their joinery profiles', () => {
  for (const kind of ['door', 'window', 'sliding', 'garage'] as const) {
    for (const dimension of ['width', 'height'] as const) {
      expectInvalid((p) => {
        const opening = p.levels[0].walls[0].openings![0];
        opening.kind = kind;
        opening.sill = 0;
        opening[dimension] = 0.02;
      }, /au moins 10 cm/);
    }
  }
});

test('import permits window sills, sliding-window sills and rejects raised doors', () => {
  assert.doesNotThrow(() => validateProject(original));
  const sliding = structuredClone(original);
  const window = sliding.levels[0].walls[0].openings![0];
  window.kind = 'sliding';
  window.sill = 0.5;
  window.height = 1.5;
  assert.doesNotThrow(() => validateProject(sliding));
  for (const kind of ['door', 'garage'] as const) {
    expectInvalid((p) => {
      const opening = p.levels[0].walls[0].openings![0];
      opening.kind = kind;
      opening.sill = 0.5;
      opening.height = 1.5;
    }, /partir du sol/);
  }
  expectInvalid((p) => {
    const opening = p.levels[0].walls[0].openings![0];
    opening.glazed = true;
    opening.kind = 'sliding';
    opening.sill = 0;
  }, /Seule une porte battante/);
});

test('import rejects a ceiling too low for the fixed-height walk camera', () => {
  expectInvalid((p) => {
    p.levels[0].ceilingHeight = 1.5;
    p.levels[0].walls.forEach((wall) => {
      wall.openings = [];
    });
  }, /au moins 1,80 m/);
});

test('null and malformed entries produce project validation errors, not TypeErrors', () => {
  const invalidEntries: [string, (project: HouseProject) => void][] = [
    ...(['roofs object', 'roofs string', 'roofs null entry'] as const).map(
      (name): [string, (project: HouseProject) => void] => [
        name,
        (p) => {
          p.site = {
            ...p.site,
            roofs: (name === 'roofs object'
              ? {}
              : name === 'roofs string'
                ? 'abc'
                : [null]) as never,
          } as never;
        },
      ],
    ),
    [
      'level',
      (p) => {
        p.levels[0] = null as never;
      },
    ],
    [
      'wall',
      (p) => {
        p.levels[0].walls[0] = null as never;
      },
    ],
    [
      'opening before sorting',
      (p) => {
        p.levels[0].walls[0].openings!.push(null as never);
      },
    ],
    [
      'room',
      (p) => {
        p.levels[0].rooms[0] = null as never;
      },
    ],
    [
      'light',
      (p) => {
        p.levels[0].lights[0] = null as never;
      },
    ],
    [
      'spawn',
      (p) => {
        p.levels[0].spawn = [] as never;
      },
    ],
    [
      'finishes',
      (p) => {
        p.finishes = [] as never;
      },
    ],
    [
      'walls',
      (p) => {
        p.levels[0].walls = {} as never;
      },
    ],
    [
      'openings',
      (p) => {
        p.levels[0].walls[0].openings = {} as never;
      },
    ],
    [
      'notes',
      (p) => {
        p.source.notes = null as never;
      },
    ],
  ];
  for (const [name, mutate] of invalidEntries) {
    const p = structuredClone(original);
    mutate(p);
    assert.throws(
      () => validateProject(p),
      (error) => error instanceof ProjectValidationError,
      name,
    );
  }
});

test('invalid optional metadata and flags are rejected instead of changing renderer behavior', () => {
  expectInvalid((p) => {
    p.levels[0].walls[0].exterior = 'false' as never;
  }, /booléen/);
  expectInvalid((p) => {
    p.levels[0].walls[0].openings![0].sill = null as never;
  }, /Dimensions/);
  expectInvalid((p) => {
    p.levels[0].walls[0].openings![0].exterior = 'false' as never;
  }, /booléen/);
  expectInvalid((p) => {
    p.levels[0].lights[0].provisional = 'false' as never;
  }, /statut/);
  expectInvalid((p) => {
    p.levels[0].rooms[0].note = {} as never;
  }, /texte/);
});

test('room floor offsets permit a lowered garage and reject invalid values', () => {
  const lowered = structuredClone(original);
  (lowered.levels[0].rooms[0] as unknown as Record<string, unknown>).floorOffset = -0.12;
  assert.doesNotThrow(() => validateProject(lowered));
  for (const value of [null, '−0.12', 0.12, -1.01]) {
    expectInvalid((p) => {
      (p.levels[0].rooms[0] as unknown as Record<string, unknown>).floorOffset = value;
    }, /décalage de sol/);
  }
});

test('import rejects a room translated outside the level even if its own label and viewpoint are valid', () => {
  expectInvalid((p) => {
    const room = p.levels[0].rooms[0];
    room.polygon = room.polygon.map(([x, z]) => [x + 100, z + 100]);
    room.label = [room.label[0] + 100, room.label[1] + 100];
    room.viewpoint = [room.viewpoint![0] + 100, room.viewpoint![1] + 100];
  }, /contour du niveau/);
});

test('import rejects room edges that cross outside a concave level despite interior vertices', () => {
  const outline: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 2],
    [2, 2],
    [2, 6],
    [0, 6],
  ];
  const room: Point2[] = [
    [1, 1],
    [5, 1],
    [1, 5],
  ];
  assert.ok(room.every((point) => pointInOrOnPolygon(point, outline)));
  assert.equal(polygonInsidePolygon(room, outline), false);
  expectInvalid((p) => {
    const level = p.levels[0];
    level.outline = outline;
    level.walls = [];
    level.spawn.position = [1.2, 1.2];
    level.rooms = [{ ...level.rooms[0], polygon: room, label: [1.3, 1.3], viewpoint: [1.3, 1.3] }];
  }, /contour du niveau/);
});

test('containment handles concave boundary vertices and permits valid shared edges', () => {
  const outline: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [4, 6],
    [3, 3],
    [2, 6],
    [0, 6],
  ];
  // The horizontal edge exits through boundary vertices, rather than crossing
  // a boundary edge at a proper interior intersection.
  const bridgingNotch: Point2[] = [
    [1, 6],
    [5, 6],
    [3, 1],
  ];
  assert.ok(bridgingNotch.every((point) => pointInOrOnPolygon(point, outline)));
  assert.equal(polygonInsidePolygon(bridgingNotch, outline), false);
  const square: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ];
  assert.equal(polygonInsidePolygon(square, square), true);
  assert.equal(
    polygonInsidePolygon(
      [
        [0, 0],
        [3, 0],
        [3, 2],
        [0, 2],
      ],
      square,
    ),
    true,
  );
  assert.equal(
    polygonInsidePolygon(
      [
        [0, 0],
        [3, 0],
        [3, 2],
        [0, 2],
      ].reverse() as Point2[],
      square,
    ),
    true,
  );
});

test('containment absorbs the millimetre quantisation of the link pack', () => {
  const square: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ];
  // A vertex lying exactly on an edge moves back by 0.71 mm at worst when the pack rounds
  // to the millimetre: the unpacked project must stay valid.
  assert.equal(
    polygonInsidePolygon(
      [
        [0, 0],
        [6, 0],
        [6, 6.0007],
        [0, 6],
      ],
      square,
    ),
    true,
  );
  assert.equal(
    polygonInsidePolygon(
      [
        [0, 0],
        [6, 0],
        [6, 6.005],
        [0, 6],
      ],
      square,
    ),
    false,
  );
});

test('import accepts a straight flight and a stairwell opening', () => {
  const valid = structuredClone(original);
  valid.levels[0].stairs = [
    { id: 'escalier', start: [1, 1], end: [1, 4], width: 0.9, steps: 15, rise: 2.8 },
  ];
  valid.levels[0].floorVoids = [
    [
      [0.5, 0.5],
      [1.5, 0.5],
      [1.5, 4.5],
      [0.5, 4.5],
    ],
  ];
  assert.doesNotThrow(() => validateProject(valid));
});

test('import accepts a quarter turn by its folded top, and rejects an unknown or cramped one', () => {
  const valid = structuredClone(original);
  // Straight, this axis would end at z 7, past the 6 m outline; folded, it leaves at 4.25, 4.25.
  valid.levels[0].stairs = [
    {
      id: 'tournant',
      start: [1, 1],
      end: [1, 7],
      width: 0.9,
      steps: 15,
      rise: 2.8,
      quarterTurn: { kind: 'landing', side: 'left', at: 'middle' },
    },
  ];
  assert.doesNotThrow(() => validateProject(valid));
  expectInvalid((p) => {
    p.levels[0].stairs = [
      {
        id: 'spirale',
        start: [1, 1],
        end: [1, 4],
        width: 0.9,
        steps: 15,
        rise: 2.8,
        quarterTurn: { kind: 'spiral', side: 'left', at: 'top' } as never,
      },
    ];
  }, /Quart tournant invalide/);
  expectInvalid((p) => {
    p.levels[0].stairs = [{ ...valid.levels[0].stairs![0], open: 'yes' as never }];
  }, /Type d’escalier invalide/);
  expectInvalid((p) => {
    p.levels[0].stairs = [
      {
        id: 'court',
        start: [1, 1],
        end: [1, 2],
        width: 0.9,
        steps: 4,
        rise: 0.8,
        quarterTurn: { kind: 'winders', side: 'left', at: 'top' },
      },
    ];
  }, /Pas assez de marches/);
});

test('import rejects a flight that cannot be climbed', () => {
  expectInvalid((p) => {
    p.levels[0].stairs = [
      { id: 'giron-court', start: [1, 1], end: [1, 1.6], width: 0.9, steps: 15, rise: 2.8 },
    ];
  }, /Giron inférieur/);
  expectInvalid((p) => {
    p.levels[0].stairs = [
      { id: 'marche-haute', start: [1, 1], end: [1, 5], width: 0.9, steps: 8, rise: 2.8 },
    ];
  }, /Hauteur de marche/);
  expectInvalid((p) => {
    p.levels[0].stairs = [
      { id: 'sans-marche', start: [1, 1], end: [1, 4], width: 0.9, steps: 0, rise: 2.8 },
    ];
  }, /Escalier invalide/);
});

test('import rejects a stair or a stairwell outside the level outline', () => {
  expectInvalid((p) => {
    p.levels[0].stairs = [
      { id: 'dehors', start: [1, 1], end: [1, 40], width: 0.9, steps: 15, rise: 2.8 },
    ];
  }, /contour du niveau/);
  expectInvalid((p) => {
    p.levels[0].floorVoids = [
      [
        [-50, 0],
        [-49, 0],
        [-49, 1],
        [-50, 1],
      ],
    ];
  }, /trémie/);
});

test('import rejects overlapping rooms but accepts rooms that only touch', () => {
  const rooms = original.levels[0].rooms;
  expectInvalid((p) => {
    p.levels[0].rooms.push({ ...structuredClone(rooms[0]), id: 'double' });
  }, /se chevauchent/);
  assert.doesNotThrow(() => validateProject(structuredClone(original)));
});

test('import rejects malformed room boundaries', () => {
  expectInvalid((p) => {
    p.levels[0].roomBoundaries = [{ id: 'b', start: [1, 1], end: [1, 1] }];
  }, /Séparation de pièces invalide/);
  expectInvalid((p) => {
    p.levels[0].roomBoundaries = [{ id: 'b', start: [1, 1], end: ['x', 2] as never }];
  }, /Séparation de pièces invalide/);
  expectInvalid((p) => {
    p.levels[0].roomBoundaries = [
      { id: 'b', start: [1, 1], end: [1, 2] },
      { id: 'b', start: [2, 1], end: [2, 2] },
    ];
  }, /Identifiant/);
});

test('a room whose only headroom is too narrow to stand in has no visit point, and validates', async () => {
  const { addWallChain, emptyHouse } = await import('../src/model/wallDraft');
  const { withRoomViewpoints } = await import('../src/model/roomViewpoint');
  const house = emptyHouse('p');
  const walled = addWallChain(
    house.levels[0],
    [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ],
    true,
    0.2,
  );
  // 1.80 m is reached only in the last 15 cm along the south wall: nowhere to stand.
  const level = withRoomViewpoints({
    ...walled,
    ceilingSlopes: [{ id: 'pente', start: [4, 0], end: [0, 0], height: 1, rise: 0.291 }],
  });
  assert.equal(level.rooms[0].viewpoint, undefined);
  validateProject({ ...house, levels: [level] });
});

test('import rejects a point with a third coordinate', () => {
  expectInvalid((p) => {
    (p.levels[0].walls[0].start as number[]).push(0);
  }, /Mur invalide/);
});

test('a short wall with a bad exterior flag reports the wall, not the flag', () => {
  expectInvalid((p) => {
    const wall = p.levels[0].walls[0];
    wall.end = [wall.start[0], wall.start[1]];
    (wall as { exterior: unknown }).exterior = 'yes';
  }, /Mur invalide/);
});

test('room overlap threshold uses exact polygon area and is invariant to order, winding, and translation', () => {
  const rect = (x0: number, x1: number, z0 = 0, z1 = 2): [number, number][] => [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const make = (a: [number, number][], b: [number, number][]) => {
    const p = structuredClone(original);
    p.levels[0].outline = [
      [-2, -2],
      [12, -2],
      [12, 8],
      [-2, 8],
    ];
    p.levels[0].walls = [];
    const mid = (poly: [number, number][]): [number, number] => [
      (Math.min(...poly.map((pt) => pt[0])) + Math.max(...poly.map((pt) => pt[0]))) / 2,
      (Math.min(...poly.map((pt) => pt[1])) + Math.max(...poly.map((pt) => pt[1]))) / 2,
    ];
    const labelA = mid(a);
    const labelB = mid(b);
    p.levels[0].rooms = [
      { id: 'r1', name: 'A', kind: 'living', polygon: a, label: labelA, viewpoint: labelA },
      { id: 'r2', name: 'B', kind: 'bedroom', polygon: b, label: labelB, viewpoint: labelB },
    ];
    return p;
  };
  // 1.20% of 2×2=4 m² (0.024×2 / 4) -> refused; 0.867% of 3×2=6 m² (0.026×2 / 6) -> accepted.
  assert.throws(() => validateProject(make(rect(0, 2), rect(1.976, 5.976))), /chevauchent/);
  assert.doesNotThrow(() => validateProject(make(rect(0, 3), rect(2.974, 6.974))));

  // Edge contact and exact 1% overlap accepted; 1.01% refused.
  assert.doesNotThrow(() => validateProject(make(rect(0, 2), rect(2, 4))));
  assert.doesNotThrow(() => validateProject(make(rect(0, 2), rect(1.98, 4))));
  assert.throws(() => validateProject(make(rect(0, 2), rect(1.9798, 4))), /chevauchent/);

  // Invariant under permutation, vertex reversal, collinear vertices, and translation.
  const aCollinear: [number, number][] = [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 2],
    [0, 2],
  ];
  const shift = (poly: [number, number][], dx: number, dz: number): [number, number][] =>
    poly.map(([x, z]) => [x + dx, z + dz]);
  const bRefuse = rect(1.976, 5.976);
  const permuted = make(bRefuse.slice().reverse(), shift(aCollinear, 0, 0).reverse());
  assert.throws(() => validateProject(permuted), /chevauchent/);
  const translated = make(shift(rect(0, 3), 1.37, 0.83), shift(rect(2.974, 6.974), 1.37, 0.83));
  assert.doesNotThrow(() => validateProject(translated));
});

test('floorVoids allow a disjoint hatch in an L concavity and reject overlapping voids', () => {
  const lVoid: [number, number][] = [
    [0.5, 0.5],
    [3.5, 0.5],
    [3.5, 1.5],
    [1.5, 1.5],
    [1.5, 3.5],
    [0.5, 3.5],
  ];
  const disjointInConcavity: [number, number][] = [
    [2.0, 2.0],
    [3.0, 2.0],
    [3.0, 3.0],
    [2.0, 3.0],
  ];
  const overlapping: [number, number][] = [
    [1.0, 1.0],
    [2.5, 1.0],
    [2.5, 2.5],
    [1.0, 2.5],
  ];
  const ok = structuredClone(original);
  ok.levels[0].floorVoids = [lVoid, disjointInConcavity];
  assert.doesNotThrow(() => validateProject(ok));

  const bad = structuredClone(original);
  bad.levels[0].floorVoids = [lVoid, overlapping];
  assert.throws(() => validateProject(bad), /trémies|chevauchent/i);
});

test('refusals a plan edit can meet name the room, and say how to attach a closed core', () => {
  const project = emptyHouse('test');
  const box = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [12, 0],
      [12, 8],
      [0, 8],
    ],
    true,
    0.3,
  );
  const core = addWallChain(
    box,
    [
      [4, 3],
      [6, 3],
      [6, 5],
      [4, 5],
    ],
    true,
    0.1,
    false,
  );
  assert.throws(
    () => validateProject({ ...project, levels: [core] }),
    /« Pièce 2 » est entourée par « Pièce 1 ».*[Rr]eliez/,
  );
  const outside = addWallChain(
    box,
    [
      [12, 2],
      [15, 2],
      [15, 5],
      [12, 5],
    ],
    false,
    0.1,
    false,
  );
  assert.throws(
    () => validateProject({ ...project, levels: [outside] }),
    /« Pièce 2 » sort du contour du niveau/,
  );
});
