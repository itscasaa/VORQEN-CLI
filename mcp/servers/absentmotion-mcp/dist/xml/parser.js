const ENTITY_DECODE = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
};
export function decodeXmlEntities(str) {
    return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, ent) => {
        if (ent.startsWith('#x') || ent.startsWith('#X')) {
            const code = parseInt(ent.slice(2), 16);
            return Number.isNaN(code) ? full : String.fromCodePoint(code);
        }
        if (ent.startsWith('#')) {
            const code = parseInt(ent.slice(1), 10);
            return Number.isNaN(code) ? full : String.fromCodePoint(code);
        }
        return ENTITY_DECODE[ent] ?? full;
    });
}
export function encodeXmlAttr(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
export function encodeXmlText(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
/**
 * Lossless ordered XML parser tailored for AbsentMotion / Alight Motion XML files.
 * Preserves exact element order, attributes, nested embedScene elements, and multiline text nodes.
 */
export function parseXml(xml) {
    let pos = 0;
    const len = xml.length;
    function skipWs() {
        while (pos < len && /\s/.test(xml[pos]))
            pos++;
    }
    function skipPrologAndComments() {
        while (pos < len) {
            skipWs();
            if (xml.startsWith('<?', pos)) {
                const end = xml.indexOf('?>', pos + 2);
                if (end === -1)
                    throw new Error('Unterminated XML processing instruction');
                pos = end + 2;
            }
            else if (xml.startsWith('<!--', pos)) {
                const end = xml.indexOf('-->', pos + 4);
                if (end === -1)
                    throw new Error('Unterminated XML comment');
                pos = end + 3;
            }
            else if (xml.startsWith('<!DOCTYPE', pos)) {
                const end = xml.indexOf('>', pos + 9);
                if (end === -1)
                    throw new Error('Unterminated DOCTYPE');
                pos = end + 1;
            }
            else {
                break;
            }
        }
    }
    function readName() {
        const start = pos;
        while (pos < len && /[A-Za-z0-9_.:-]/.test(xml[pos]))
            pos++;
        return xml.slice(start, pos);
    }
    function parseElement() {
        if (xml[pos] !== '<') {
            throw new Error(`Expected '<' at offset ${pos}`);
        }
        pos++; // skip '<'
        const tag = readName();
        if (!tag)
            throw new Error(`Missing tag name at offset ${pos}`);
        const attrs = {};
        while (pos < len) {
            skipWs();
            if (xml.startsWith('/>', pos)) {
                pos += 2;
                return { tag, attrs, children: [] };
            }
            if (xml[pos] === '>') {
                pos++;
                break;
            }
            const attrName = readName();
            if (!attrName) {
                throw new Error(`Unexpected character '${xml[pos]}' in tag <${tag}> at offset ${pos}`);
            }
            skipWs();
            if (xml[pos] !== '=') {
                throw new Error(`Expected '=' after attribute '${attrName}' at offset ${pos}`);
            }
            pos++;
            skipWs();
            const quote = xml[pos];
            if (quote !== '"' && quote !== "'") {
                throw new Error(`Expected quote for attribute '${attrName}' at offset ${pos}`);
            }
            pos++;
            const valStart = pos;
            const valEnd = xml.indexOf(quote, valStart);
            if (valEnd === -1) {
                throw new Error(`Unterminated attribute '${attrName}' in <${tag}>`);
            }
            attrs[attrName] = decodeXmlEntities(xml.slice(valStart, valEnd));
            pos = valEnd + 1;
        }
        const children = [];
        let textBuf = '';
        let hasNonWsText = false;
        while (pos < len) {
            if (xml.startsWith('</', pos)) {
                pos += 2;
                const closeTag = readName();
                skipWs();
                if (xml[pos] !== '>') {
                    throw new Error(`Expected '>' in closing tag </${closeTag}> at offset ${pos}`);
                }
                pos++;
                if (closeTag !== tag) {
                    throw new Error(`Mismatched closing tag </${closeTag}>, expected </${tag}>`);
                }
                const node = { tag, attrs, children };
                if (children.length === 0 && (hasNonWsText || tag === 'content')) {
                    node.text = decodeXmlEntities(textBuf);
                }
                return node;
            }
            else if (xml.startsWith('<!--', pos)) {
                const end = xml.indexOf('-->', pos + 4);
                if (end === -1)
                    throw new Error('Unterminated XML comment');
                pos = end + 3;
            }
            else if (xml.startsWith('<![CDATA[', pos)) {
                const end = xml.indexOf(']]>', pos + 9);
                if (end === -1)
                    throw new Error('Unterminated CDATA');
                textBuf += xml.slice(pos + 9, end);
                hasNonWsText = true;
                pos = end + 3;
            }
            else if (xml[pos] === '<') {
                children.push(parseElement());
            }
            else {
                const nextLt = xml.indexOf('<', pos);
                const chunk = nextLt === -1 ? xml.slice(pos) : xml.slice(pos, nextLt);
                if (/\S/.test(chunk))
                    hasNonWsText = true;
                textBuf += chunk;
                pos = nextLt === -1 ? len : nextLt;
            }
        }
        throw new Error(`Unclosed tag <${tag}>`);
    }
    // Strip UTF-8 BOM if present
    if (xml.charCodeAt(0) === 0xfeff)
        pos = 1;
    skipPrologAndComments();
    return parseElement();
}
export function serializeXml(node, includeDeclaration = true) {
    const lines = [];
    if (includeDeclaration) {
        lines.push("<?xml version='1.0' encoding='UTF-8' ?>");
    }
    function renderNode(n, depth) {
        const indent = '  '.repeat(depth);
        const attrStr = Object.entries(n.attrs)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => ` ${k}="${encodeXmlAttr(String(v))}"`)
            .join('');
        if (n.children.length === 0 && n.text === undefined) {
            lines.push(`${indent}<${n.tag}${attrStr} />`);
            return;
        }
        if (n.children.length === 0 && n.text !== undefined) {
            lines.push(`${indent}<${n.tag}${attrStr}>${encodeXmlText(n.text)}</${n.tag}>`);
            return;
        }
        lines.push(`${indent}<${n.tag}${attrStr}>`);
        for (const child of n.children) {
            renderNode(child, depth + 1);
        }
        lines.push(`${indent}</${n.tag}>`);
    }
    renderNode(node, 0);
    return lines.join('\n') + '\n';
}
export function cloneNode(node) {
    return {
        tag: node.tag,
        attrs: { ...node.attrs },
        children: node.children.map(cloneNode),
        ...(node.text !== undefined ? { text: node.text } : {}),
    };
}
export function findChild(node, tag) {
    return node.children.find((c) => c.tag === tag);
}
export function ensureChild(node, tag, attrs = {}) {
    let child = findChild(node, tag);
    if (!child) {
        child = { tag, attrs: { ...attrs }, children: [] };
        node.children.push(child);
    }
    return child;
}
