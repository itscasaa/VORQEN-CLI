import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from '../config.js';
import { parseXml } from '../xml/parser.js';
export const EASING_PRESETS = {
    linear: {
        name: 'linear',
        description: 'Constant speed (no easing)',
        xmlValue: '',
    },
    easeIn: {
        name: 'easeIn',
        description: 'Slow start, fast end',
        xmlValue: 'cubicBezier 0.42 0.0 1.0 1.0',
    },
    easeOut: {
        name: 'easeOut',
        description: 'Fast start, smooth slow end',
        xmlValue: 'cubicBezier 0.0 0.0 0.58 1.0',
    },
    easeInOut: {
        name: 'easeInOut',
        description: 'Smooth S-curve start and end',
        xmlValue: 'cubicBezier 0.42 0.0 0.58 1.0',
    },
    snappyOut: {
        name: 'snappyOut',
        description: 'Very punchy fast-in, silky settle (popular for JJ/velocity edits)',
        xmlValue: 'cubicBezier 0.0 0.0 0.2 1.0',
    },
    snappyIn: {
        name: 'snappyIn',
        description: 'Long slow buildup, explosive end',
        xmlValue: 'cubicBezier 0.8 0.0 1.0 1.0',
    },
    snappyInOut: {
        name: 'snappyInOut',
        description: 'Aggressive whip/snap transition curve',
        xmlValue: 'cubicBezier 0.85 0.0 0.15 1.0',
    },
    expoOut: {
        name: 'expoOut',
        description: 'Exponential deceleration',
        xmlValue: 'cubicBezier 0.16 1.0 0.3 1.0',
    },
    expoIn: {
        name: 'expoIn',
        description: 'Exponential acceleration',
        xmlValue: 'cubicBezier 0.7 0.0 0.84 0.0',
    },
    overshoot: {
        name: 'overshoot',
        description: 'Bounces slightly past target before settling',
        xmlValue: 'cubicBezier 0.34 1.56 0.64 1.0',
    },
    anticipate: {
        name: 'anticipate',
        description: 'Pulls back slightly before launching forward',
        xmlValue: 'cubicBezier 0.36 0.0 0.66 -0.56',
    },
    bounceBack: {
        name: 'bounceBack',
        description: 'Anticipate + overshoot spring feel',
        xmlValue: 'cubicBezier 0.68 -0.6 0.32 1.6',
    },
    step: {
        name: 'step',
        description: 'Instant hold/jump to next keyframe',
        xmlValue: 'step 1.0 0.0',
    },
};
export function resolveEasing(input) {
    if (!input || input.trim() === '' || input.trim().toLowerCase() === 'linear') {
        return undefined;
    }
    const trimmed = input.trim();
    const preset = EASING_PRESETS[trimmed] || Object.values(EASING_PRESETS).find((p) => p.name.toLowerCase() === trimmed.toLowerCase());
    if (preset) {
        return preset.xmlValue || undefined;
    }
    return trimmed;
}
class AbsentMotionCatalog {
    effectsCache = null;
    shapesCache = null;
    loadEffects(forceReload = false) {
        if (this.effectsCache && !forceReload)
            return this.effectsCache;
        const map = new Map();
        // 1. Load 256+ built-in JSON effect schemas
        if (fs.existsSync(PATHS.effectsDir)) {
            const files = fs.readdirSync(PATHS.effectsDir).filter((f) => f.endsWith('.json'));
            for (const file of files) {
                try {
                    const raw = JSON.parse(fs.readFileSync(path.join(PATHS.effectsDir, file), 'utf8'));
                    const id = String(raw.id || path.basename(file, '.json'));
                    const xmlId = id.includes('.') ? id : `absent.${id}`;
                    const params = Array.isArray(raw.params)
                        ? raw.params.map((p) => ({
                            id: String(p.id ?? ''),
                            label: p.label ? String(p.label) : undefined,
                            type: String(p.type ?? 'float'),
                            default: p.default,
                            min: typeof p.min === 'number' ? p.min : undefined,
                            max: typeof p.max === 'number' ? p.max : undefined,
                            step: typeof p.step === 'number' ? p.step : undefined,
                            options: Array.isArray(p.options) ? p.options.map(String) : undefined,
                            when: typeof p.when === 'object' && p.when !== null ? p.when : undefined,
                        }))
                        : [];
                    const schema = {
                        id,
                        xmlId,
                        name: String(raw.name || id),
                        category: String(raw.category || 'other'),
                        description: raw.description ? String(raw.description) : undefined,
                        source: 'builtin',
                        params,
                    };
                    map.set(xmlId.toLowerCase(), schema);
                }
                catch {
                    // Skip malformed JSON
                }
            }
        }
        // 2. Load community effect packs catalog from effect-packs.json
        if (fs.existsSync(PATHS.effectPacksJson)) {
            try {
                const packData = JSON.parse(fs.readFileSync(PATHS.effectPacksJson, 'utf8'));
                const items = Array.isArray(packData.items) ? packData.items : [];
                for (const pack of items) {
                    if (pack.kind !== 'effect' || !Array.isArray(pack.contents))
                        continue;
                    const packTitle = String(pack.title || pack.name || 'community');
                    for (const entry of pack.contents) {
                        const id = String(entry.id || '');
                        if (!id)
                            continue;
                        const key = id.toLowerCase();
                        if (!map.has(key)) {
                            map.set(key, {
                                id,
                                xmlId: id,
                                name: String(entry.name || id),
                                category: Array.isArray(pack.tags) && pack.tags[0] ? String(pack.tags[0]).toLowerCase() : 'community',
                                description: `Community effect from "${packTitle}" pack`,
                                source: 'community',
                                pack: packTitle,
                                params: [],
                            });
                        }
                    }
                }
            }
            catch {
                // Ignore pack parse error
            }
        }
        this.effectsCache = map;
        return map;
    }
    getEffect(idOrName) {
        const map = this.loadEffects();
        const q = idOrName.trim().toLowerCase();
        if (map.has(q))
            return map.get(q);
        if (map.has(`absent.${q}`))
            return map.get(`absent.${q}`);
        for (const eff of map.values()) {
            if (eff.id.toLowerCase() === q || eff.name.toLowerCase() === q) {
                return eff;
            }
        }
        return undefined;
    }
    searchEffects(opts = {}) {
        const map = this.loadEffects();
        const q = (opts.query || '').trim().toLowerCase();
        const cat = (opts.category || '').trim().toLowerCase();
        const src = opts.source || 'builtin';
        const limit = opts.limit ?? 40;
        const results = [];
        for (const eff of map.values()) {
            if (src !== 'all' && eff.source !== src)
                continue;
            if (cat && eff.category.toLowerCase() !== cat)
                continue;
            if (q) {
                const hay = `${eff.id} ${eff.xmlId} ${eff.name} ${eff.category} ${eff.description || ''} ${eff.pack || ''}`.toLowerCase();
                if (!hay.includes(q))
                    continue;
            }
            results.push(eff);
        }
        results.sort((a, b) => a.name.localeCompare(b.name));
        return results.slice(0, limit);
    }
    listEffectCategories() {
        const counts = {};
        for (const eff of this.loadEffects().values()) {
            if (eff.source !== 'builtin')
                continue;
            counts[eff.category] = (counts[eff.category] || 0) + 1;
        }
        return counts;
    }
    loadShapes(forceReload = false) {
        if (this.shapesCache && !forceReload)
            return this.shapesCache;
        const shapes = [
            {
                name: 'Rectangle',
                s: '.rect',
                fillType: 'color',
                defaultProperties: [{ name: 'size', type: 'vec2', value: '200.000000,200.000000' }],
                hasPathStroke: false,
            },
        ];
        if (fs.existsSync(PATHS.shapesXml)) {
            try {
                const root = parseXml(fs.readFileSync(PATHS.shapesXml, 'utf8'));
                for (const child of root.children) {
                    if (child.tag !== 'shape')
                        continue;
                    const props = child.children
                        .filter((c) => c.tag === 'property')
                        .map((p) => ({
                        name: p.attrs.name || '',
                        type: p.attrs.type || 'float',
                        value: p.attrs.value || '0',
                    }));
                    shapes.push({
                        name: child.attrs.name || child.attrs.s || 'Shape',
                        s: child.attrs.s || '.rect',
                        fillType: child.attrs.fillType || 'color',
                        defaultProperties: props,
                        hasPathStroke: child.children.some((c) => c.tag === 'path-stroke'),
                    });
                }
            }
            catch {
                // Fallback to built-in rect only
            }
        }
        this.shapesCache = shapes;
        return shapes;
    }
    findShape(nameOrCode) {
        const q = nameOrCode.trim().toLowerCase();
        return this.loadShapes().find((sh) => sh.s.toLowerCase() === q || sh.s.toLowerCase() === `.${q}` || sh.name.toLowerCase() === q);
    }
    listFonts() {
        const readDirFonts = (sub) => {
            const dir = path.join(PATHS.fontsDir, sub);
            if (!fs.existsSync(dir))
                return [];
            return fs
                .readdirSync(dir)
                .filter((f) => /\.(ttf|otf|ttc|woff2?)$/i.test(f))
                .sort();
        };
        return {
            builtin: readDirFonts('builtin'),
            google: readDirFonts('google'),
            imported: readDirFonts('imported'),
        };
    }
}
export const catalog = new AbsentMotionCatalog();
