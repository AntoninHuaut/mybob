import type { WallPlateParams, WallPlatePost } from '../../model';
import { fail, record } from '../../validation';
import { anyParamsCodec, type CategoryModel, type ParamsCodec } from '../categoryModel';

/** Append only: a share link stores the index. */
export const WALL_PLATE_POSTS = ['socket', 'rj45', 'tv', 'cable', 'switch', 'shutter'] as const;
/** The posts that operate something of the house. */
export type ControlPost = 'switch' | 'shutter';
export const isControlPost = (post: WallPlatePost): post is ControlPost =>
  post === 'switch' || post === 'shutter';
export const MAX_PLATE_POSTS = 5;
const PLATE = 0.08;
/** Standard distance between the centres of two posts. */
const PITCH = 0.071;

export const plateWidth = (posts: number) =>
  Math.round((PLATE + PITCH * (posts - 1)) * 1000) / 1000;

/** Centre of each post along the plate, closer together on a narrower plate. */
export const postOffsets = (posts: readonly WallPlatePost[], width: number) => {
  const pitch = Math.min(PITCH, width / posts.length);
  return posts.map((_, index) => (index - (posts.length - 1) / 2) * pitch);
};

const wallPlateCodec: ParamsCodec<WallPlateParams> = {
  pack(writer, { posts }) {
    writer.u(posts.length);
    for (const post of posts) writer.oneOf(WALL_PLATE_POSTS, post);
  },
  unpack: (reader) => ({
    posts: Array.from({ length: reader.count(MAX_PLATE_POSTS) }, () =>
      reader.oneOf(WALL_PLATE_POSTS),
    ),
  }),
};

function checkTargets({ posts, targets }: WallPlateParams) {
  if (targets === undefined) return;
  if (
    !Array.isArray(targets) ||
    targets.length !== posts.length ||
    !targets.every(
      (ids, index) =>
        Array.isArray(ids) &&
        (!ids.length || isControlPost(posts[index])) &&
        ids.every((id) => typeof id === 'string' && id) &&
        new Set(ids).size === ids.length,
    )
  )
    fail('Seul un poste interrupteur ou commande de volet se relie, une fois à chaque élément.');
}

export const wallPlateModel: CategoryModel = {
  codec: anyParamsCodec(wallPlateCodec),
  presets: {
    'wall-plate': {
      name: 'Prise ou interrupteur',
      label: 'Prise ou interrupteur',
      width: PLATE,
      depth: 0.01,
      height: PLATE,
      elevation: 0.26,
      color: '#f7f7f4',
      params: { posts: ['socket'] },
      minDimension: {
        size: 0.005,
        message: 'Les dimensions de la plaque doivent être comprises entre 0,5 cm et 20 m.',
      },
    },
  },
  validate(item) {
    if (item.kind !== 'wall-plate') return;
    const posts: unknown = record(item.params) ? item.params.posts : undefined;
    if (
      !Array.isArray(posts) ||
      !posts.length ||
      posts.length > MAX_PLATE_POSTS ||
      !posts.every((post) => WALL_PLATE_POSTS.includes(post))
    )
      fail('Une plaque murale porte de un à cinq postes connus.');
    checkTargets(item.params);
  },
  complete(item, input) {
    if (item.kind === 'wall-plate' && input.width === undefined && item.params.posts)
      item.width = plateWidth(item.params.posts.length);
  },
};
