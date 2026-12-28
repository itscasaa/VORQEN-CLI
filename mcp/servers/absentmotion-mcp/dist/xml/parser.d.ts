import type { XmlNode } from './types.js';
export declare function decodeXmlEntities(str: string): string;
export declare function encodeXmlAttr(str: string): string;
export declare function encodeXmlText(str: string): string;
/**
 * Lossless ordered XML parser tailored for AbsentMotion / Alight Motion XML files.
 * Preserves exact element order, attributes, nested embedScene elements, and multiline text nodes.
 */
export declare function parseXml(xml: string): XmlNode;
export declare function serializeXml(node: XmlNode, includeDeclaration?: boolean): string;
export declare function cloneNode(node: XmlNode): XmlNode;
export declare function findChild(node: XmlNode, tag: string): XmlNode | undefined;
export declare function ensureChild(node: XmlNode, tag: string, attrs?: Record<string, string>): XmlNode;
