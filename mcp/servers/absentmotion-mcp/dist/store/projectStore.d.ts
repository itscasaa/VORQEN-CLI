import type { ProjectIndexEntry, XmlNode } from '../xml/types.js';
type RawIndexTuple = [string, number, number, number, number, number, number, boolean];
export declare function inferMimeType(filePath: string): string;
export declare function inferMediaKind(mime: string): 'image' | 'video' | 'audio';
export declare function toAbsentFileUri(filePath: string): string;
export declare class ProjectStoreManager {
    ensureDirectories(): void;
    getProjectXmlPath(projectId: string): string;
    getProjectMediaDir(projectId: string): string;
    readIndexRaw(): Record<string, RawIndexTuple>;
    writeIndexRaw(index: Record<string, RawIndexTuple>): void;
    listProjects(): ProjectIndexEntry[];
    resolveProjectId(idOrTitle: string): string;
    loadScene(projectIdOrTitle: string): Promise<{
        projectId: string;
        scene: XmlNode;
        source: 'live' | 'disk';
    }>;
    createBackup(projectId: string, note?: string): string | null;
    listBackups(projectIdOrTitle: string): Array<{
        file: string;
        path: string;
        size: number;
        modifiedTime: number;
    }>;
    restoreBackup(projectIdOrTitle: string, backupFilename: string): Promise<{
        projectId: string;
        restoredFrom: string;
        syncedToLive: boolean;
    }>;
    saveScene(projectId: string, scene: XmlNode, opts?: {
        backup?: boolean;
        reason?: string;
        syncLive?: boolean;
    }): Promise<{
        xmlPath: string;
        xmlBytes: number;
        backupPath: string | null;
        syncedToLive: boolean;
    }>;
    syncProjectIndexEntry(projectId: string, scene: XmlNode, xmlBytes: number): void;
    createProject(opts: {
        title: string;
        width?: number;
        height?: number;
        fps?: number;
        totalTime?: number;
        bgcolor?: string;
    }): Promise<{
        projectId: string;
        xmlPath: string;
        scene: XmlNode;
    }>;
    duplicateProject(projectIdOrTitle: string, newTitle?: string): Promise<{
        projectId: string;
        xmlPath: string;
        title: string;
    }>;
    importXmlProject(xmlFilePath: string, customTitle?: string): Promise<{
        projectId: string;
        xmlPath: string;
        title: string;
    }>;
    exportXmlProject(projectIdOrTitle: string, outputPath: string): Promise<{
        projectId: string;
        outputPath: string;
        bytes: number;
    }>;
    copyMediaIntoProject(projectId: string, sourceFilePath: string): {
        destPath: string;
        mediaUri: string;
        filename: string;
        mimeType: string;
        kind: 'image' | 'video' | 'audio';
        fileSize: number;
    };
}
export declare const projectStore: ProjectStoreManager;
export {};
