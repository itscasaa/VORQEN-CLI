import type { KeyframeInput, XmlNode } from './types.js';
import { VISUAL_LAYER_TAGS } from './types.js';
import { cloneNode, ensureChild, findChild } from './parser.js';
import { catalog, resolveEasing } from '../catalog/catalog.js';

export function formatFloat(n: number): string {
  return Number.isFinite(n) ? n.toFixed(6) : '0.000000';
}

export function normalizeHexColor(color: string): string {
  let c = color.trim();
  if (!c.startsWith('#')) c = `#${c}`;
  // Convert #RRGGBB -> #ffRRGGBB (AbsentMotion uses #AARRGGBB)
  if (c.length === 7) {
    return `#ff${c.slice(1).toLowerCase()}`;
  }
  if (c.length === 4) {
    const r = c[1], g = c[2], b = c[3];
    return `#ff${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return c.toLowerCase();
}

export function formatPropertyValue(type: string, value: unknown): string {
  if (typeof value === 'string') {
    if (type === 'color') return normalizeHexColor(value);
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    if (type === 'int' || type === 'choice' || type === 'enum') {
      return String(Math.round(value));
    }
    return formatFloat(value);
  }
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === 'number' ? formatFloat(v) : String(v))).join(',');
  }
  return String(value ?? '0');
}

export function mapParamTypeToXmlType(paramType: string): string {
  switch (paramType.toLowerCase()) {
    case 'float':
    case 'angle':
    case 'percent':
    case 'choice':
    case 'enum':
      return 'float';
    case 'int':
      return 'int';
    case 'bool':
    case 'boolean':
      return 'bool';
    case 'color':
      return 'color';
    case 'vec2':
    case 'point':
      return 'vec2';
    case 'vec3':
      return 'vec3';
    case 'string':
    case 'text':
      return 'string';
    default:
      return paramType;
  }
}

export function getLayers(scene: XmlNode): XmlNode[] {
  return scene.children.filter((c) => VISUAL_LAYER_TAGS.has(c.tag));
}

export function getAllLayerIds(scene: XmlNode): Set<number> {
  const ids = new Set<number>();
  function walk(node: XmlNode): void {
    if (VISUAL_LAYER_TAGS.has(node.tag) && node.attrs.id) {
      const parsed = Number(node.attrs.id);
      if (Number.isFinite(parsed)) ids.add(parsed);
    }
    for (const child of node.children) walk(child);
  }
  walk(scene);
  return ids;
}

export function allocateLayerId(scene: XmlNode): string {
  const used = getAllLayerIds(scene);
  let candidate = Math.floor(10000000 + Math.random() * 89000000);
  while (used.has(candidate)) {
    candidate++;
  }
  return String(candidate);
}

export function findLayerById(scene: XmlNode, layerId: string | number): { layer: XmlNode; parentScene: XmlNode; index: number } | undefined {
  const target = String(layerId);
  function walk(container: XmlNode): { layer: XmlNode; parentScene: XmlNode; index: number } | undefined {
    for (let i = 0; i < container.children.length; i++) {
      const child = container.children[i];
      if (VISUAL_LAYER_TAGS.has(child.tag) && child.attrs.id === target) {
        return { layer: child, parentScene: container, index: i };
      }
      if (child.tag === 'embedScene') {
        const innerScene = child.children.find((c) => c.tag === 'scene');
        if (innerScene) {
          const found = walk(innerScene);
          if (found) return found;
        }
      }
    }
    return undefined;
  }
  return walk(scene);
}

export function summarizeScene(scene: XmlNode) {
  const media = scene.children
    .filter((c) => c.tag === 'media')
    .map((m) => ({
      uri: m.attrs.uri,
      filename: m.attrs.filename,
      type: m.attrs.type,
      width: m.attrs.width ? Number(m.attrs.width) : undefined,
      height: m.attrs.height ? Number(m.attrs.height) : undefined,
      duration: m.attrs.duration ? Number(m.attrs.duration) : undefined,
    }));

  const bookmarks = scene.children
    .filter((c) => c.tag === 'bookmark' && c.attrs.t !== undefined)
    .map((b) => Number(b.attrs.t))
    .sort((a, b) => a - b);

  const layers = getLayers(scene).map((l, idx) => summarizeLayer(l, idx));

  return {
    title: scene.attrs.title || 'Untitled',
    width: Number(scene.attrs.width || 1080),
    height: Number(scene.attrs.height || 1920),
    fps: Number(scene.attrs.fps || 60),
    totalTime: Number(scene.attrs.totalTime || 5000),
    bgcolor: scene.attrs.bgcolor || '#ff000000',
    modifiedTime: scene.attrs.modifiedTime ? Number(scene.attrs.modifiedTime) : undefined,
    mediaCount: media.length,
    bookmarkCount: bookmarks.length,
    bookmarks,
    layerCount: layers.length,
    layers,
    media,
  };
}

export function summarizeLayer(layer: XmlNode, zIndex?: number): Record<string, unknown> {
  const transform = findChild(layer, 'transform');
  const readProp = (parent: XmlNode | undefined, tag: string) => {
    if (!parent) return undefined;
    const node = findChild(parent, tag);
    if (!node) return undefined;
    const kfs = node.children.filter((c) => c.tag === 'kf');
    if (kfs.length > 0) {
      return {
        keyframes: kfs.map((k) => ({
          t: Number(k.attrs.t),
          v: k.attrs.v,
          ...(k.attrs.e ? { e: k.attrs.e } : {}),
        })),
      };
    }
    return node.attrs.value;
  };

  const effects = layer.children
    .filter((c) => c.tag === 'effect')
    .map((eff, idx) => ({
      index: idx,
      id: eff.attrs.id,
      hidden: eff.attrs.hidden === 'true',
      locallyApplied: eff.attrs.locallyApplied === 'true',
      properties: eff.children
        .filter((p) => p.tag === 'property')
        .map((p) => {
          const kfs = p.children.filter((k) => k.tag === 'kf');
          return {
            name: p.attrs.name,
            type: p.attrs.type,
            ...(kfs.length > 0
              ? {
                  keyframes: kfs.map((k) => ({
                    t: Number(k.attrs.t),
                    v: k.attrs.v,
                    ...(k.attrs.e ? { e: k.attrs.e } : {}),
                  })),
                }
              : { value: p.attrs.value }),
          };
        }),
    }));

  const contentNode = findChild(layer, 'content');
  const fillColorNode = findChild(layer, 'fillColor');
  const innerScene = layer.tag === 'embedScene' ? findChild(layer, 'scene') : undefined;

  return {
    zIndex,
    id: layer.attrs.id,
    tag: layer.tag,
    label: layer.attrs.label || (layer.tag === 'text' ? contentNode?.text?.slice(0, 40) : undefined) || layer.tag,
    startTime: Number(layer.attrs.startTime || 0),
    endTime: Number(layer.attrs.endTime || 0),
    hidden: layer.attrs.hidden === 'true',
    locked: layer.attrs.locked === 'true',
    parent: layer.attrs.parent || undefined,
    blending: layer.attrs.blending || undefined,
    shape: layer.attrs.s || undefined,
    fillType: layer.attrs.fillType || undefined,
    fillColor: fillColorNode?.attrs.value || undefined,
    fillImage: layer.attrs.fillImage || undefined,
    src: layer.attrs.src || undefined,
    text: contentNode?.text,
    font: layer.attrs.font || undefined,
    fontSize: layer.attrs.size ? Number(layer.attrs.size) : undefined,
    align: layer.attrs.align || undefined,
    transform: transform
      ? {
          location: readProp(transform, 'location'),
          scale: readProp(transform, 'scale'),
          rotation: readProp(transform, 'rotation'),
          pivot: readProp(transform, 'pivot'),
          opacity: readProp(transform, 'opacity'),
        }
      : undefined,
    effectsCount: effects.length,
    effects,
    ...(innerScene ? { childLayers: getLayers(innerScene).map((cl, ci) => summarizeLayer(cl, ci)) } : {}),
  };
}

export function createEmptyScene(opts: {
  title: string;
  width?: number;
  height?: number;
  fps?: number;
  totalTime?: number;
  bgcolor?: string;
}): XmlNode {
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const fps = opts.fps ?? 60;
  const totalTime = opts.totalTime ?? 5000;
  const bgcolor = normalizeHexColor(opts.bgcolor ?? '#ff000000');

  return {
    tag: 'scene',
    attrs: {
      title: opts.title,
      width: String(width),
      height: String(height),
      exportWidth: String(width),
      exportHeight: String(height),
      precompose: 'dynamicResolution',
      bgcolor,
      totalTime: String(totalTime),
      fps: String(fps),
      depthOrder: 'true',
      amver: '1002592',
      ffver: '106',
      am: 'app.absentmotion',
      amplatform: 'android',
      retime: 'freeze',
      retimeAdaptFPS: 'false',
      modifiedTime: String(Date.now()),
    },
    children: [],
  };
}

export function touchScene(scene: XmlNode): void {
  scene.attrs.modifiedTime = String(Date.now());
  // Ensure totalTime covers all layers
  let maxEnd = Number(scene.attrs.totalTime || 0);
  for (const layer of getLayers(scene)) {
    const end = Number(layer.attrs.endTime || 0);
    if (end > maxEnd) maxEnd = end;
  }
  if (maxEnd > 0) {
    scene.attrs.totalTime = String(maxEnd);
  }
}

export function resolveNormalizedTime(layer: XmlNode, kf: KeyframeInput): number {
  if (typeof kf.t === 'number') {
    return kf.t;
  }
  if (typeof kf.timeMs === 'number') {
    const start = Number(layer.attrs.startTime || 0);
    const end = Number(layer.attrs.endTime || 1000);
    const dur = Math.max(1, end - start);
    return (kf.timeMs - start) / dur;
  }
  return 0;
}

export function applyKeyframesToNode(layer: XmlNode, targetNode: XmlNode, keyframes: KeyframeInput[], replace = true): void {
  delete targetNode.attrs.value;
  if (replace) {
    targetNode.children = targetNode.children.filter((c) => c.tag !== 'kf');
  }

  for (const kf of keyframes) {
    const t = resolveNormalizedTime(layer, kf);
    const tStr = formatFloat(t);
    const easing = resolveEasing(kf.e);

    // Replace existing keyframe at nearly identical t if merging
    if (!replace) {
      targetNode.children = targetNode.children.filter(
        (c) => !(c.tag === 'kf' && Math.abs(Number(c.attrs.t) - t) < 0.0001)
      );
    }

    const attrs: Record<string, string> = {
      t: tStr,
      v: kf.v,
    };
    if (easing) attrs.e = easing;

    targetNode.children.push({
      tag: 'kf',
      attrs,
      children: [],
    });
  }

  // Sort keyframes by ascending t
  targetNode.children.sort((a, b) => {
    if (a.tag !== 'kf' || b.tag !== 'kf') return 0;
    return Number(a.attrs.t) - Number(b.attrs.t);
  });
}

export function setTransformProperty(
  layer: XmlNode,
  prop: 'location' | 'scale' | 'rotation' | 'pivot' | 'opacity',
  value?: string,
  keyframes?: KeyframeInput[],
  replaceKeyframes = true
): void {
  const transform = ensureChild(layer, 'transform');
  const propNode = ensureChild(transform, prop);
  if (keyframes && keyframes.length > 0) {
    applyKeyframesToNode(layer, propNode, keyframes, replaceKeyframes);
  } else if (value !== undefined) {
    propNode.children = [];
    propNode.attrs.value = value;
  }
}

export function buildTransformNode(
  scene: XmlNode,
  opts?: {
    x?: number;
    y?: number;
    z?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    pivotX?: number;
    pivotY?: number;
  }
): XmlNode {
  const cx = Number(scene.attrs.width || 1080) / 2;
  const cy = Number(scene.attrs.height || 1920) / 2;
  const x = opts?.x ?? cx;
  const y = opts?.y ?? cy;
  const z = opts?.z ?? 0;

  const children: XmlNode[] = [
    {
      tag: 'location',
      attrs: { value: `${formatFloat(x)},${formatFloat(y)},${formatFloat(z)}` },
      children: [],
    },
  ];

  if (opts?.pivotX !== undefined || opts?.pivotY !== undefined) {
    children.push({
      tag: 'pivot',
      attrs: { value: `${formatFloat(opts.pivotX ?? 0)},${formatFloat(opts.pivotY ?? 0)}` },
      children: [],
    });
  }
  if (opts?.rotation !== undefined && opts.rotation !== 0) {
    children.push({
      tag: 'rotation',
      attrs: { value: formatFloat(opts.rotation) },
      children: [],
    });
  }
  if (opts?.scaleX !== undefined || opts?.scaleY !== undefined) {
    children.push({
      tag: 'scale',
      attrs: { value: `${formatFloat(opts.scaleX ?? 1)},${formatFloat(opts.scaleY ?? 1)}` },
      children: [],
    });
  }
  if (opts?.opacity !== undefined && opts.opacity !== 1) {
    children.push({
      tag: 'opacity',
      attrs: { value: formatFloat(opts.opacity) },
      children: [],
    });
  }

  return { tag: 'transform', attrs: {}, children };
}

export function addShapeLayer(
  scene: XmlNode,
  opts: {
    label?: string;
    shape?: string;
    startTime?: number;
    endTime?: number;
    width?: number;
    height?: number;
    color?: string;
    fillType?: string;
    x?: number;
    y?: number;
    z?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    parent?: string;
    blending?: string;
    strokeColor?: string;
    strokeWidth?: number;
    cornerRadius?: number;
    insertIndex?: number;
  }
): XmlNode {
  const id = allocateLayerId(scene);
  const shapePreset = catalog.findShape(opts.shape || '.rect');
  const sCode = shapePreset?.s || (opts.shape?.startsWith('.') ? opts.shape : `.${opts.shape || 'rect'}`);
  const startTime = opts.startTime ?? 0;
  const endTime = opts.endTime ?? Number(scene.attrs.totalTime || 5000);
  const fillType = opts.fillType ?? shapePreset?.fillType ?? 'color';

  const attrs: Record<string, string> = {
    id,
    label: opts.label || shapePreset?.name || 'Shape',
    startTime: String(Math.round(startTime)),
    endTime: String(Math.round(endTime)),
    fillType,
    mediaFillMode: 'fill',
    s: sCode,
  };
  if (opts.parent) attrs.parent = opts.parent;
  if (opts.blending) attrs.blending = opts.blending;

  const children: XmlNode[] = [buildTransformNode(scene, opts)];

  if (fillType === 'color') {
    children.push({
      tag: 'fillColor',
      attrs: { value: normalizeHexColor(opts.color || '#ff4693b4') },
      children: [],
    });
  }

  if (opts.strokeColor || opts.strokeWidth) {
    children.push({
      tag: 'border',
      attrs: { direction: 'outside', id: '1' },
      children: [
        { tag: 'color', attrs: { value: normalizeHexColor(opts.strokeColor || '#ffffffff') }, children: [] },
        { tag: 'size', attrs: { value: formatFloat(opts.strokeWidth ?? 6) }, children: [] },
      ],
    });
  }

  // Default properties from shape catalog or custom size
  const propsMap = new Map<string, { type: string; value: string }>();
  if (shapePreset) {
    for (const p of shapePreset.defaultProperties) {
      propsMap.set(p.name, { type: p.type, value: p.value });
    }
  }
  if (opts.width !== undefined || opts.height !== undefined || !propsMap.has('size')) {
    if (sCode === '.rect' || sCode === '.roundrect' || sCode === '.circle' || sCode === '.plus' || opts.width !== undefined || opts.height !== undefined) {
      const w = opts.width ?? 200;
      const h = opts.height ?? 200;
      propsMap.set('size', { type: 'vec2', value: `${formatFloat(w)},${formatFloat(h)}` });
    }
  }
  if (opts.cornerRadius !== undefined) {
    propsMap.set('cornerRadius', { type: 'float', value: formatFloat(opts.cornerRadius) });
  }

  for (const [name, p] of propsMap.entries()) {
    children.push({
      tag: 'property',
      attrs: { name, type: p.type, value: p.value },
      children: [],
    });
  }

  const layer: XmlNode = { tag: 'shape', attrs, children };
  insertLayer(scene, layer, opts.insertIndex);
  touchScene(scene);
  return layer;
}

export function addTextLayer(
  scene: XmlNode,
  opts: {
    text: string;
    label?: string;
    startTime?: number;
    endTime?: number;
    fontSize?: number;
    font?: string;
    color?: string;
    align?: 'left' | 'center' | 'right';
    x?: number;
    y?: number;
    z?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    strokeColor?: string;
    strokeWidth?: number;
    shadowColor?: string;
    shadowSize?: number;
    parent?: string;
    blending?: string;
    insertIndex?: number;
  }
): XmlNode {
  const id = allocateLayerId(scene);
  const startTime = opts.startTime ?? 0;
  const endTime = opts.endTime ?? Number(scene.attrs.totalTime || 5000);

  const attrs: Record<string, string> = {
    id,
    label: opts.label || opts.text.slice(0, 32) || 'Text',
    startTime: String(Math.round(startTime)),
    endTime: String(Math.round(endTime)),
    fillType: 'color',
    mediaFillMode: 'fill',
    size: formatFloat(opts.fontSize ?? 48),
    font: opts.font || 'sans-serif',
    align: opts.align || 'center',
  };
  if (opts.parent) attrs.parent = opts.parent;
  if (opts.blending) attrs.blending = opts.blending;

  const children: XmlNode[] = [
    buildTransformNode(scene, opts),
    { tag: 'fillColor', attrs: { value: normalizeHexColor(opts.color || '#ffffffff') }, children: [] },
    { tag: 'content', attrs: {}, children: [], text: opts.text },
  ];

  if (opts.strokeColor || opts.strokeWidth) {
    children.push({
      tag: 'border',
      attrs: { direction: 'outside', id: '1' },
      children: [
        { tag: 'color', attrs: { value: normalizeHexColor(opts.strokeColor || '#ff000000') }, children: [] },
        { tag: 'size', attrs: { value: formatFloat(opts.strokeWidth ?? 6) }, children: [] },
      ],
    });
  }

  if (opts.shadowColor || opts.shadowSize) {
    children.push({
      tag: 'shadow',
      attrs: { direction: 'outside' },
      children: [
        { tag: 'color', attrs: { value: normalizeHexColor(opts.shadowColor || '#aa000000') }, children: [] },
        { tag: 'size', attrs: { value: formatFloat(opts.shadowSize ?? 12) }, children: [] },
        { tag: 'offset', attrs: { value: '0.000000,6.000000' }, children: [] },
      ],
    });
  }

  const layer: XmlNode = { tag: 'text', attrs, children };
  insertLayer(scene, layer, opts.insertIndex);
  touchScene(scene);
  return layer;
}

export function addMediaLayer(
  scene: XmlNode,
  opts: {
    kind: 'image' | 'video' | 'audio';
    mediaUri: string;
    filename: string;
    mimeType: string;
    fileSize: number;
    width?: number;
    height?: number;
    durationUs?: number;
    label?: string;
    startTime?: number;
    endTime?: number;
    x?: number;
    y?: number;
    z?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    parent?: string;
    blending?: string;
    insertIndex?: number;
  }
): XmlNode {
  // Ensure <media> declaration exists at top of scene
  const existingMedia = scene.children.find((c) => c.tag === 'media' && c.attrs.uri === opts.mediaUri);
  if (!existingMedia) {
    const mediaAttrs: Record<string, string> = {
      uri: opts.mediaUri,
      filename: opts.filename,
      title: opts.filename,
      type: opts.mimeType,
      size: String(opts.fileSize),
      orientation: '0',
      infoUpdated: String(Date.now()),
      width: String(opts.width ?? 0),
      height: String(opts.height ?? 0),
    };
    if (opts.durationUs !== undefined) {
      mediaAttrs.duration = String(opts.durationUs);
    }
    const firstNonMedia = scene.children.findIndex((c) => c.tag !== 'media');
    const mediaNode: XmlNode = { tag: 'media', attrs: mediaAttrs, children: [] };
    if (firstNonMedia === -1) {
      scene.children.push(mediaNode);
    } else {
      scene.children.splice(firstNonMedia, 0, mediaNode);
    }
  }

  const id = allocateLayerId(scene);
  const startTime = opts.startTime ?? 0;
  const endTime = opts.endTime ?? Number(scene.attrs.totalTime || 5000);

  if (opts.kind === 'audio') {
    const layer: XmlNode = {
      tag: 'audio',
      attrs: {
        id,
        label: opts.label || opts.filename,
        startTime: String(Math.round(startTime)),
        endTime: String(Math.round(endTime)),
        src: opts.mediaUri,
      },
      children: [],
    };
    insertLayer(scene, layer, opts.insertIndex);
    touchScene(scene);
    return layer;
  }

  const sceneW = Number(scene.attrs.width || 1080);
  const sceneH = Number(scene.attrs.height || 1920);
  const halfW = (opts.width && opts.width > 0 ? Math.min(opts.width, sceneW) : sceneW) / 2;
  const halfH = (opts.height && opts.height > 0 ? Math.min(opts.height, sceneH) : sceneH) / 2;

  const attrs: Record<string, string> = {
    id,
    label: opts.label || opts.filename,
    startTime: String(Math.round(startTime)),
    endTime: String(Math.round(endTime)),
    fillType: 'media',
    fillImage: opts.mediaUri,
    mediaFillMode: 'fill',
    s: '.rect',
  };
  if (opts.kind === 'video') {
    attrs.outTime = String(Math.round(endTime - startTime));
  }
  if (opts.parent) attrs.parent = opts.parent;
  if (opts.blending) attrs.blending = opts.blending;

  const layer: XmlNode = {
    tag: 'shape',
    attrs,
    children: [
      buildTransformNode(scene, opts),
      {
        tag: 'property',
        attrs: { name: 'size', type: 'vec2', value: `${formatFloat(halfW)},${formatFloat(halfH)}` },
        children: [],
      },
    ],
  };

  insertLayer(scene, layer, opts.insertIndex);
  touchScene(scene);
  return layer;
}

export function addNullOrCameraLayer(
  scene: XmlNode,
  opts: {
    kind: 'nullobj' | 'camera';
    label?: string;
    startTime?: number;
    endTime?: number;
    x?: number;
    y?: number;
    z?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    parent?: string;
    fov?: number;
    insertIndex?: number;
  }
): XmlNode {
  const id = allocateLayerId(scene);
  const startTime = opts.startTime ?? 0;
  const endTime = opts.endTime ?? Number(scene.attrs.totalTime || 5000);

  const attrs: Record<string, string> = {
    id,
    label: opts.label || (opts.kind === 'camera' ? 'Camera 1' : 'Null 1'),
    startTime: String(Math.round(startTime)),
    endTime: String(Math.round(endTime)),
    mediaFillMode: 'fill',
    ...(opts.kind === 'nullobj' ? { type: 'perspective' } : {}),
  };
  if (opts.parent) attrs.parent = opts.parent;

  const children: XmlNode[] = [buildTransformNode(scene, opts)];
  if (opts.kind === 'camera') {
    children.push({
      tag: 'property',
      attrs: { name: 'fov', type: 'float', value: formatFloat(opts.fov ?? 60) },
      children: [],
    });
  }

  const layer: XmlNode = { tag: opts.kind, attrs, children };
  insertLayer(scene, layer, opts.insertIndex);
  touchScene(scene);
  return layer;
}

export function insertLayer(scene: XmlNode, layer: XmlNode, insertIndex?: number): void {
  if (insertIndex === undefined) {
    scene.children.push(layer);
    return;
  }
  const layerIndices: number[] = [];
  scene.children.forEach((c, i) => {
    if (VISUAL_LAYER_TAGS.has(c.tag)) layerIndices.push(i);
  });
  if (insertIndex <= 0) {
    const first = layerIndices[0] ?? scene.children.length;
    scene.children.splice(first, 0, layer);
  } else if (insertIndex >= layerIndices.length) {
    scene.children.push(layer);
  } else {
    scene.children.splice(layerIndices[insertIndex], 0, layer);
  }
}

export function addEffectToLayer(
  layer: XmlNode,
  opts: {
    effectId: string;
    params?: Record<string, unknown>;
    keyframes?: Record<string, KeyframeInput[]>;
    locallyApplied?: boolean;
    hidden?: boolean;
  }
): { effectNode: XmlNode; effectIndex: number; resolvedId: string } {
  const schema = catalog.getEffect(opts.effectId);
  const xmlId = schema?.xmlId || (opts.effectId.includes('.') ? opts.effectId : `absent.${opts.effectId}`);

  const effectNode: XmlNode = {
    tag: 'effect',
    attrs: {
      id: xmlId,
      locallyApplied: String(opts.locallyApplied ?? true),
      ...(opts.hidden ? { hidden: 'true' } : {}),
    },
    children: [],
  };

  // Populate default params from schema first so AbsentMotion renders cleanly
  const appliedKeys = new Set<string>();
  if (schema) {
    for (const param of schema.params) {
      const xmlType = mapParamTypeToXmlType(param.type);
      const userKfs = opts.keyframes?.[param.id];
      const hasUserVal = opts.params && Object.prototype.hasOwnProperty.call(opts.params, param.id);
      const val = hasUserVal ? opts.params![param.id] : param.default;

      const propNode: XmlNode = {
        tag: 'property',
        attrs: { name: param.id, type: xmlType },
        children: [],
      };

      if (userKfs && userKfs.length > 0) {
        applyKeyframesToNode(layer, propNode, userKfs, true);
      } else {
        propNode.attrs.value = formatPropertyValue(xmlType, val ?? 0);
      }

      effectNode.children.push(propNode);
      appliedKeys.add(param.id);
    }
  }

  // Add any custom/extra params not in schema (e.g., community effects)
  if (opts.params) {
    for (const [k, v] of Object.entries(opts.params)) {
      if (appliedKeys.has(k)) continue;
      const inferredType =
        typeof v === 'boolean'
          ? 'bool'
          : typeof v === 'string' && v.startsWith('#')
            ? 'color'
            : typeof v === 'string' && v.includes(',')
              ? 'vec2'
              : 'float';
      effectNode.children.push({
        tag: 'property',
        attrs: { name: k, type: inferredType, value: formatPropertyValue(inferredType, v) },
        children: [],
      });
      appliedKeys.add(k);
    }
  }

  if (opts.keyframes) {
    for (const [k, kfs] of Object.entries(opts.keyframes)) {
      if (appliedKeys.has(k)) continue;
      const propNode: XmlNode = {
        tag: 'property',
        attrs: { name: k, type: 'float' },
        children: [],
      };
      applyKeyframesToNode(layer, propNode, kfs, true);
      effectNode.children.push(propNode);
    }
  }

  // Insert effect before shape <property> nodes (matches AbsentMotion XML layout)
  const firstShapeProp = layer.children.findIndex((c) => c.tag === 'property');
  if (firstShapeProp === -1) {
    layer.children.push(effectNode);
  } else {
    layer.children.splice(firstShapeProp, 0, effectNode);
  }

  const allEffects = layer.children.filter((c) => c.tag === 'effect');
  return { effectNode, effectIndex: allEffects.length - 1, resolvedId: xmlId };
}

export function updateEffectOnLayer(
  layer: XmlNode,
  effectIndex: number,
  opts: {
    params?: Record<string, unknown>;
    keyframes?: Record<string, KeyframeInput[]>;
    replaceKeyframes?: boolean;
    hidden?: boolean;
  }
): XmlNode {
  const effects = layer.children.filter((c) => c.tag === 'effect');
  const eff = effects[effectIndex];
  if (!eff) {
    throw new Error(`Effect index ${effectIndex} not found on layer ${layer.attrs.id} (layer has ${effects.length} effects)`);
  }

  if (opts.hidden !== undefined) {
    if (opts.hidden) eff.attrs.hidden = 'true';
    else delete eff.attrs.hidden;
  }

  const schema = catalog.getEffect(eff.attrs.id || '');

  if (opts.params) {
    for (const [k, v] of Object.entries(opts.params)) {
      let propNode = eff.children.find((c) => c.tag === 'property' && c.attrs.name === k);
      const paramDef = schema?.params.find((p) => p.id === k);
      const xmlType = propNode?.attrs.type || (paramDef ? mapParamTypeToXmlType(paramDef.type) : typeof v === 'boolean' ? 'bool' : typeof v === 'string' && v.startsWith('#') ? 'color' : 'float');
      if (!propNode) {
        propNode = { tag: 'property', attrs: { name: k, type: xmlType }, children: [] };
        eff.children.push(propNode);
      }
      propNode.children = [];
      propNode.attrs.value = formatPropertyValue(xmlType, v);
    }
  }

  if (opts.keyframes) {
    for (const [k, kfs] of Object.entries(opts.keyframes)) {
      let propNode = eff.children.find((c) => c.tag === 'property' && c.attrs.name === k);
      const paramDef = schema?.params.find((p) => p.id === k);
      const xmlType = propNode?.attrs.type || (paramDef ? mapParamTypeToXmlType(paramDef.type) : 'float');
      if (!propNode) {
        propNode = { tag: 'property', attrs: { name: k, type: xmlType }, children: [] };
        eff.children.push(propNode);
      }
      applyKeyframesToNode(layer, propNode, kfs, opts.replaceKeyframes ?? true);
    }
  }

  return eff;
}

export function duplicateLayer(scene: XmlNode, layerId: string, labelSuffix = ' Copy', timeOffsetMs = 0): XmlNode {
  const found = findLayerById(scene, layerId);
  if (!found) throw new Error(`Layer ${layerId} not found`);
  const copy = cloneNode(found.layer);
  const newId = allocateLayerId(scene);
  copy.attrs.id = newId;
  if (copy.attrs.label) {
    copy.attrs.label = `${copy.attrs.label}${labelSuffix}`;
  }
  if (timeOffsetMs !== 0) {
    copy.attrs.startTime = String(Math.max(0, Number(copy.attrs.startTime || 0) + Math.round(timeOffsetMs)));
    copy.attrs.endTime = String(Math.max(1, Number(copy.attrs.endTime || 0) + Math.round(timeOffsetMs)));
  }
  found.parentScene.children.splice(found.index + 1, 0, copy);
  touchScene(scene);
  return copy;
}

export function splitLayerAt(scene: XmlNode, layerId: string, splitTimeMs: number): { left: XmlNode; right: XmlNode } {
  const found = findLayerById(scene, layerId);
  if (!found) throw new Error(`Layer ${layerId} not found`);
  const start = Number(found.layer.attrs.startTime || 0);
  const end = Number(found.layer.attrs.endTime || 0);
  const split = Math.round(splitTimeMs);
  if (split <= start || split >= end) {
    throw new Error(`splitTimeMs (${split}) must be strictly between startTime (${start}) and endTime (${end})`);
  }

  const right = cloneNode(found.layer);
  right.attrs.id = allocateLayerId(scene);
  found.layer.attrs.endTime = String(split);
  right.attrs.startTime = String(split);
  right.attrs.endTime = String(end);

  found.parentScene.children.splice(found.index + 1, 0, right);
  touchScene(scene);
  return { left: found.layer, right };
}

export function groupLayers(scene: XmlNode, layerIds: string[], label = 'Group'): XmlNode {
  const targets = layerIds
    .map((id) => ({ id, found: findLayerById(scene, id) }))
    .filter((x): x is { id: string; found: NonNullable<ReturnType<typeof findLayerById>> } => Boolean(x.found));

  if (targets.length === 0) throw new Error('No matching layers found to group');

  let minStart = Infinity;
  let maxEnd = 0;
  for (const t of targets) {
    const s = Number(t.found.layer.attrs.startTime || 0);
    const e = Number(t.found.layer.attrs.endTime || 0);
    if (s < minStart) minStart = s;
    if (e > maxEnd) maxEnd = e;
  }
  const duration = Math.max(1, maxEnd - minStart);

  // Extract layers in original order from root scene
  const idSet = new Set(targets.map((t) => t.id));
  const extracted: XmlNode[] = [];
  let firstIdx = -1;
  scene.children = scene.children.filter((c, idx) => {
    if (VISUAL_LAYER_TAGS.has(c.tag) && c.attrs.id && idSet.has(c.attrs.id)) {
      if (firstIdx === -1) firstIdx = idx;
      const cloned = cloneNode(c);
      // Shift layer timing to group-local time
      cloned.attrs.startTime = String(Math.max(0, Number(cloned.attrs.startTime || 0) - minStart));
      cloned.attrs.endTime = String(Math.max(1, Number(cloned.attrs.endTime || 0) - minStart));
      extracted.push(cloned);
      return false;
    }
    return true;
  });

  const innerScene = createEmptyScene({
    title: label,
    width: Number(scene.attrs.width || 1080),
    height: Number(scene.attrs.height || 1920),
    fps: Number(scene.attrs.fps || 60),
    totalTime: duration,
    bgcolor: '#00000000',
  });
  innerScene.children.push(...extracted);

  const embed: XmlNode = {
    tag: 'embedScene',
    attrs: {
      id: allocateLayerId(scene),
      label,
      startTime: String(minStart),
      endTime: String(maxEnd),
      fillType: 'intrinsic',
      outTime: String(duration),
      mediaFillMode: 'fill',
    },
    children: [buildTransformNode(scene), innerScene],
  };

  if (firstIdx >= 0 && firstIdx <= scene.children.length) {
    scene.children.splice(firstIdx, 0, embed);
  } else {
    scene.children.push(embed);
  }
  touchScene(scene);
  return embed;
}
