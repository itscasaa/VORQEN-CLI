import android.content.Context;
import android.net.Uri;
import app.absentmotion.desk.DeskAppState;
import app.absentmotion.editor.AudioActionsKt;
import app.absentmotion.editor.EditorActionsKt;
import app.absentmotion.editor.EditorState;
import app.absentmotion.editor.GroupActionsKt;
import app.absentmotion.editor.StructureActionsKt;
import app.absentmotion.editor.VideoActionsKt;
import app.absentmotion.engine.EngineThread;
import app.absentmotion.export.AudioFormat;
import app.absentmotion.export.AudioSettings;
import app.absentmotion.export.Codec;
import app.absentmotion.export.DeskExportStoreKt;
import app.absentmotion.export.DeskExports;
import app.absentmotion.export.ExportKind;
import app.absentmotion.export.ExportResult;
import app.absentmotion.export.ExportSettings;
import app.absentmotion.export.ExportSpace;
import app.absentmotion.export.ExportStore;
import app.absentmotion.export.Exporter;
import app.absentmotion.export.FrameInterpolation;
import app.absentmotion.export.ImageKind;
import app.absentmotion.export.MotionBlur;
import app.absentmotion.export.OpenExport;
import app.absentmotion.export.SmoothLevel;
import app.absentmotion.model.Scene;
import app.absentmotion.model.XmlNode;
import app.absentmotion.pc.MainKt;
import app.absentmotion.pc.engine.DesktopEngine;
import app.absentmotion.pc.platform.DesktopPlatform;
import kotlin.Unit;
import kotlin.coroutines.Continuation;
import kotlin.coroutines.CoroutineContext;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.functions.Function0;
import kotlin.jvm.functions.Function1;
import kotlin.jvm.functions.Function2;
import kotlinx.coroutines.BuildersKt;
import kotlinx.coroutines.CoroutineScope;
import org.json.JSONObject;

import javax.imageio.ImageIO;
import javax.swing.SwingUtilities;
import java.awt.Component;
import java.awt.Frame;
import java.awt.image.BufferedImage;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Unified JVM Helper & Live Bridge for AbsentMotion MCP Server.
 *
 * Modes:
 *   1. --render-frame <xmlPath> <outPng> <timeMs> <width> <height> <accurateBlur>
 *   2. --export <xmlPath> <outPath> <kind> <shortSide> <fps> <codec> <container> <quality> <frameMs>
 *   3. --live-bridge   (starts 127.0.0.1 HTTP JSON Bridge + launches official AbsentMotion UI)
 */
public final class AbsentMotionHelper {

    private static volatile DeskAppState discoveredAppState = null;

    public static void main(String[] args) throws Exception {
        if (args.length == 0) {
            System.err.println("Usage: AbsentMotionHelper [--render-frame | --export | --live-bridge]");
            System.exit(1);
        }

        String mode = args[0];
        switch (mode) {
            case "--render-frame":
                runRenderFrame(args);
                break;
            case "--export":
                runExport(args);
                break;
            case "--live-bridge":
                runLiveBridge();
                break;
            default:
                System.err.println("Unknown mode: " + mode);
                System.exit(1);
        }
    }

    // -------------------------------------------------------------------------
    // Kotlin value-class reflection helpers (handles Kotlin mangled names cleanly)
    // -------------------------------------------------------------------------

    private static Method findMethodByPrefix(Class<?> cls, String prefix, int paramCount) throws NoSuchMethodException {
        for (Method m : cls.getDeclaredMethods()) {
            if (m.getName().startsWith(prefix) && m.getParameterCount() == paramCount) {
                m.setAccessible(true);
                return m;
            }
        }
        for (Method m : cls.getMethods()) {
            if (m.getName().startsWith(prefix) && m.getParameterCount() == paramCount) {
                m.setAccessible(true);
                return m;
            }
        }
        throw new NoSuchMethodException("Method starting with " + prefix + "(" + paramCount + ") not found on " + cls.getName());
    }

    private static XmlNode parseSceneXml(String xmlText) throws Exception {
        Method parse = findMethodByPrefix(Scene.Companion.getClass(), "parse-", 1);
        for (Method m : Scene.Companion.getClass().getDeclaredMethods()) {
            if (m.getName().startsWith("parse-") && m.getParameterCount() == 1 && m.getParameterTypes()[0] == String.class) {
                m.setAccessible(true);
                return (XmlNode) m.invoke(Scene.Companion, xmlText);
            }
        }
        return (XmlNode) parse.invoke(Scene.Companion, xmlText);
    }

    private static String sceneToXml(XmlNode node) throws Exception {
        Method toXml = findMethodByPrefix(Scene.class, "toXml-impl", 1);
        return (String) toXml.invoke(null, node);
    }

    private static int sceneWidth(XmlNode node) throws Exception {
        Method m = findMethodByPrefix(Scene.class, "getWidth-impl", 1);
        return (Integer) m.invoke(null, node);
    }

    private static int sceneHeight(XmlNode node) throws Exception {
        Method m = findMethodByPrefix(Scene.class, "getHeight-impl", 1);
        return (Integer) m.invoke(null, node);
    }

    private static String sceneTitle(XmlNode node) {
        try {
            Method m = findMethodByPrefix(Scene.class, "getTitle-impl", 1);
            Object res = m.invoke(null, node);
            return res != null ? res.toString() : "Untitled";
        } catch (Exception e) {
            return "Untitled";
        }
    }

    private static Scene boxScene(XmlNode node) throws Exception {
        Method m = Scene.class.getMethod("box-impl", XmlNode.class);
        return (Scene) m.invoke(null, node);
    }

    private static void engineSetScene(DesktopEngine engine, XmlNode sceneNode, File baseDir) throws Exception {
        Method m = findMethodByPrefix(DesktopEngine.class, "setScene-", 2);
        m.invoke(engine, sceneNode, baseDir);
    }

    private static XmlNode getEditorExportScene(EditorState editor) throws Exception {
        Method m = findMethodByPrefix(EditorState.class, "getExportScene-", 0);
        return (XmlNode) m.invoke(editor);
    }

    // -------------------------------------------------------------------------
    // MODE 1: Headless Native Frame Render
    // -------------------------------------------------------------------------

    private static void runRenderFrame(String[] args) throws Exception {
        if (args.length < 3) {
            throw new IllegalArgumentException("Expected: --render-frame <xmlPath> <outPng> [timeMs] [width] [height] [accurateBlur]");
        }
        File xmlFile = new File(args[1]);
        File outFile = new File(args[2]);
        int timeMs = args.length > 3 ? Integer.parseInt(args[3]) : 0;
        int reqW = args.length > 4 ? Integer.parseInt(args[4]) : 0;
        int reqH = args.length > 5 ? Integer.parseInt(args[5]) : 0;
        boolean accurateBlur = args.length <= 6 || Boolean.parseBoolean(args[6]);

        String xmlText = Files.readString(xmlFile.toPath(), StandardCharsets.UTF_8);
        renderXmlToPng(xmlText, xmlFile.getParentFile(), outFile, timeMs, reqW, reqH, accurateBlur);
    }

    private static JSONObject renderXmlToPng(
            String xmlText,
            File baseDir,
            File outFile,
            int timeMs,
            int reqW,
            int reqH,
            boolean accurateBlur
    ) throws Exception {
        File assets = DesktopPlatform.INSTANCE.assets();
        XmlNode sceneNode = parseSceneXml(xmlText);
        int sw = Math.max(1, sceneWidth(sceneNode));
        int sh = Math.max(1, sceneHeight(sceneNode));

        int outW;
        int outH;
        if (reqW > 0 && reqH > 0) {
            outW = reqW;
            outH = reqH;
        } else if (reqW > 0) {
            outW = reqW;
            outH = Math.max(1, (int) Math.round((double) sh * reqW / sw));
        } else if (reqH > 0) {
            outH = reqH;
            outW = Math.max(1, (int) Math.round((double) sw * reqH / sh));
        } else {
            double scale = Math.min(1.0, 1200.0 / Math.max(sw, sh));
            outW = Math.max(1, (int) Math.round(sw * scale));
            outH = Math.max(1, (int) Math.round(sh * scale));
        }

        if (outFile.getParentFile() != null) {
            outFile.getParentFile().mkdirs();
        }

        try (DesktopEngine engine = new DesktopEngine(assets, null, false)) {
            engineSetScene(engine, sceneNode, baseDir);
            engine.setAccurateBlur(accurateBlur);
            BufferedImage img = engine.render(timeMs, outW, outH);
            ImageIO.write(img, "png", outFile);
            JSONObject info = new JSONObject();
            info.put("ok", true);
            info.put("outputPath", outFile.getAbsolutePath());
            info.put("width", outW);
            info.put("height", outH);
            info.put("timeMs", timeMs);
            info.put("loadedEffects", engine.getDefinitions().size() - engine.getLoadErrors().size());
            info.put("loadErrors", engine.getLoadErrors().size());
            System.out.println(info.toString());
            return info;
        }
    }

    // -------------------------------------------------------------------------
    // MODE 2: Headless Native Export (Video / GIF / Image / Audio)
    // -------------------------------------------------------------------------

    private static void runExport(String[] args) throws Exception {
        if (args.length < 3) {
            throw new IllegalArgumentException("Expected: --export <xmlPath> <outPath> [kind] [shortSide] [fps] [codec] [container] [quality] [frameMs]");
        }
        File xmlFile = new File(args[1]);
        File outFile = new File(args[2]);
        String kindStr = args.length > 3 ? args[3].toLowerCase() : "video";
        int shortSide = args.length > 4 ? Integer.parseInt(args[4]) : 1080;
        int fps = args.length > 5 ? Integer.parseInt(args[5]) : 60;
        String codecStr = args.length > 6 ? args[6].toLowerCase() : "h264";
        String containerStr = args.length > 7 ? args[7].toLowerCase() : "mp4";
        float quality = args.length > 8 ? Float.parseFloat(args[8]) : 0.85f;
        int frameMs = args.length > 9 ? Integer.parseInt(args[9]) : 0;

        if (outFile.getParentFile() != null) {
            outFile.getParentFile().mkdirs();
        }

        String xmlText = Files.readString(xmlFile.toPath(), StandardCharsets.UTF_8);

        // Fast-path high-res image export via DesktopEngine
        if ("image".equals(kindStr)) {
            XmlNode sceneNode = parseSceneXml(xmlText);
            int sw = Math.max(1, sceneWidth(sceneNode));
            int sh = Math.max(1, sceneHeight(sceneNode));
            double scale = (double) shortSide / Math.min(sw, sh);
            int w = Math.max(1, (int) Math.round(sw * scale));
            int h = Math.max(1, (int) Math.round(sh * scale));
            renderXmlToPng(xmlText, xmlFile.getParentFile(), outFile, frameMs, w, h, true);
            return;
        }

        ExportKind kind;
        switch (kindStr) {
            case "gif":
                kind = ExportKind.valueOf("Gif");
                break;
            case "audio":
                kind = ExportKind.Audio;
                break;
            default:
                kind = ExportKind.valueOf("Video");
                break;
        }

        Codec codec;
        switch (codecStr) {
            case "hevc": codec = Codec.Hevc; break;
            case "av1": codec = Codec.Av1; break;
            case "vp9": codec = Codec.Vp9; break;
            case "prores": codec = Codec.ProRes; break;
            default: codec = Codec.H264; break;
        }

        app.absentmotion.export.Container container;
        switch (containerStr) {
            case "mov": container = app.absentmotion.export.Container.Mov; break;
            case "webm": container = app.absentmotion.export.Container.WebM; break;
            case "mkv": container = app.absentmotion.export.Container.Mkv; break;
            default: container = app.absentmotion.export.Container.Mp4; break;
        }

        Context ctx = new Context();
        EngineThread engineThread = new EngineThread(0xFF000000, ctx, () -> false);
        DirectFileExportStore directStore = new DirectFileExportStore(outFile);
        Exporter exporter = new Exporter(ctx, engineThread, directStore, null, directStore, directStore, directStore, directStore);

        ExportSettings settings = new ExportSettings(
                shortSide,
                fps,
                codec,
                quality,
                ImageKind.values()[0],
                95,
                0xFF000000,
                FrameInterpolation.values()[0],
                container,
                new AudioSettings(),
                AudioFormat.values()[0],
                SmoothLevel.values()[0],
                MotionBlur.values()[0],
                0,
                false,
                false
        );

        XmlNode sceneNode = parseSceneXml(xmlText);
        Method exportMethod = findMethodByPrefix(Exporter.class, "export-", 10);

        Object result = BuildersKt.runBlocking(
                EmptyCoroutineContext.INSTANCE,
                (Function2<CoroutineScope, Continuation<? super Object>, Object>) (scope, cont) -> {
                    try {
                        Function1<Object, Unit> statusCb = (msg) -> Unit.INSTANCE;
                        Function1<Float, Unit> progressCb = (p) -> Unit.INSTANCE;
                        return exportMethod.invoke(
                                exporter,
                                kind,
                                sceneNode,
                                settings,
                                frameMs,
                                outFile.getName(),
                                statusCb,
                                null,
                                false,
                                progressCb,
                                cont
                        );
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }
        );

        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("outputPath", outFile.getAbsolutePath());
        out.put("exists", outFile.exists());
        out.put("bytes", outFile.exists() ? outFile.length() : 0);
        if (result instanceof ExportResult) {
            ExportResult er = (ExportResult) result;
            out.put("mime", er.getMime());
            out.put("where", er.getWhere());
        }
        System.out.println(out.toString());
        System.exit(0);
    }

    private static final class DirectFileExportStore implements ExportStore {
        private final File targetFile;

        DirectFileExportStore(File targetFile) {
            this.targetFile = targetFile;
        }

        private static void trackExport(RandomAccessFile raf, File file) {
            try {
                Method m = DeskExportStoreKt.class.getDeclaredMethod("tracked", RandomAccessFile.class, File.class);
                m.setAccessible(true);
                m.invoke(null, raf, file);
            } catch (Throwable ignored) {}
        }

        private static void untrackExport(RandomAccessFile raf) {
            try {
                Method m = DeskExportStoreKt.class.getDeclaredMethod("untrack", RandomAccessFile.class);
                m.setAccessible(true);
                m.invoke(null, raf);
            } catch (Throwable ignored) {}
        }

        @Override
        public Uri save(String name, String mime, String sub, Function1<? super OutputStream, Unit> writer) {
            try (FileOutputStream fos = new FileOutputStream(targetFile)) {
                writer.invoke(fos);
                fos.flush();
                return Uri.Companion.fromFile(targetFile);
            } catch (IOException e) {
                throw new RuntimeException(e);
            }
        }

        @Override
        public OpenExport open(String name, String mime, String sub) {
            try {
                if (targetFile.getParentFile() != null) targetFile.getParentFile().mkdirs();
                RandomAccessFile raf = new RandomAccessFile(targetFile, "rw");
                raf.setLength(0);
                trackExport(raf, targetFile);
                return new OpenExport(
                        raf.getFD(),
                        () -> {
                            try {
                                untrackExport(raf);
                                raf.close();
                            } catch (IOException ignored) {}
                            return Unit.INSTANCE;
                        },
                        () -> Uri.Companion.fromFile(targetFile),
                        () -> {
                            try {
                                untrackExport(raf);
                                raf.close();
                            } catch (IOException ignored) {}
                            targetFile.delete();
                            return Unit.INSTANCE;
                        }
                );
            } catch (IOException e) {
                throw new RuntimeException(e);
            }
        }

        @Override
        public String location(String sub) {
            return targetFile.getParent() != null ? targetFile.getParent() : ".";
        }

        @Override
        public ExportSpace storage(String sub) {
            return ExportStore.DefaultImpls.storage(this, sub);
        }

        @Override
        public void delete(Uri uri) {
            if (targetFile.exists()) targetFile.delete();
        }

        @Override
        public String sequenceFolder(String name, String sub) {
            File dir = new File(targetFile.getParentFile(), name);
            dir.mkdirs();
            return dir.getAbsolutePath();
        }
    }

    // -------------------------------------------------------------------------
    // MODE 3: Live App Bridge (127.0.0.1 HTTP JSON Server + Official AbsentMotion UI)
    // -------------------------------------------------------------------------

    private static void runLiveBridge() throws Exception {
        int port = Integer.parseInt(System.getProperty("absentmotion.bridge.port", "47821"));

        // Start background DeskAppState discovery thread
        Thread finder = new Thread(() -> {
            while (discoveredAppState == null) {
                try {
                    Thread.sleep(400);
                    DeskAppState found = findDeskAppStateFromFrames();
                    if (found != null) {
                        discoveredAppState = found;
                        System.out.println("[AbsentMotionBridge] Connected to live DeskAppState!");
                        break;
                    }
                } catch (Throwable ignored) {}
            }
        }, "MCP-StateDiscovery");
        finder.setDaemon(true);
        finder.start();

        // Start lightweight localhost HTTP/1.1 JSON server (zero external deps!)
        Thread serverThread = new Thread(() -> startHttpBridge(port), "MCP-HttpBridge");
        serverThread.setDaemon(true);
        serverThread.start();

        // Launch official AbsentMotion PC UI cleanly
        MainKt.main(new String[0]);
    }

    private static DeskAppState findDeskAppStateFromFrames() {
        Frame[] frames = Frame.getFrames();
        if (frames == null || frames.length == 0) return null;

        Set<Object> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        ArrayDeque<Object> queue = new ArrayDeque<>();

        for (Frame f : frames) {
            enqueueComponentTree(f, queue, visited);
        }

        int steps = 0;
        final int MAX_STEPS = 40000;

        while (!queue.isEmpty() && steps < MAX_STEPS) {
            Object cur = queue.poll();
            if (cur == null) continue;
            steps++;

            if (cur instanceof DeskAppState) {
                return (DeskAppState) cur;
            }

            Class<?> cls = cur.getClass();
            if (cls.isPrimitive() || cur instanceof String || cur instanceof Number || cur instanceof Boolean || cur instanceof Enum<?>) {
                continue;
            }

            if (cls.isArray()) {
                if (!cls.getComponentType().isPrimitive()) {
                    int len = Math.min(Array.getLength(cur), 2048);
                    for (int i = 0; i < len; i++) {
                        Object el = Array.get(cur, i);
                        if (el != null && visited.add(el)) queue.add(el);
                    }
                }
                continue;
            }

            if (cur instanceof Collection<?>) {
                try {
                    for (Object el : (Collection<?>) cur) {
                        if (el != null && visited.add(el)) queue.add(el);
                    }
                } catch (Throwable ignored) {}
                continue;
            }

            if (cur instanceof Map<?, ?>) {
                try {
                    for (Object val : ((Map<?, ?>) cur).values()) {
                        if (val != null && visited.add(val)) queue.add(val);
                    }
                } catch (Throwable ignored) {}
                continue;
            }

            String name = cls.getName();
            // Skip JDK internal classes that disallow setAccessible on Java 21
            if (name.startsWith("java.") || name.startsWith("javax.") || name.startsWith("sun.") || name.startsWith("jdk.") || name.startsWith("org.jetbrains.skia.")) {
                continue;
            }

            for (Class<?> c = cls; c != null && c != Object.class; c = c.getSuperclass()) {
                String cn = c.getName();
                if (cn.startsWith("java.") || cn.startsWith("javax.") || cn.startsWith("sun.") || cn.startsWith("jdk.")) {
                    break;
                }
                for (Field field : c.getDeclaredFields()) {
                    if (java.lang.reflect.Modifier.isStatic(field.getModifiers())) continue;
                    if (field.getType().isPrimitive()) continue;
                    try {
                        field.setAccessible(true);
                        Object val = field.get(cur);
                        if (val != null && visited.add(val)) {
                            if (val instanceof DeskAppState) return (DeskAppState) val;
                            queue.add(val);
                        }
                    } catch (Throwable ignored) {}
                }
            }
        }
        return null;
    }

    private static void enqueueComponentTree(Component comp, ArrayDeque<Object> queue, Set<Object> visited) {
        if (comp == null) return;
        if (visited.add(comp)) {
            queue.add(comp);
        }
        if (comp instanceof java.awt.Container) {
            for (Component child : ((java.awt.Container) comp).getComponents()) {
                enqueueComponentTree(child, queue, visited);
            }
        }
    }

    private static DeskAppState requireAppState() {
        DeskAppState s = discoveredAppState;
        if (s == null) {
            s = findDeskAppStateFromFrames();
            if (s != null) discoveredAppState = s;
        }
        return s;
    }

    private static void startHttpBridge(int port) {
        try (ServerSocket server = new ServerSocket(port, 32, InetAddress.getByName("127.0.0.1"))) {
            System.out.println("[AbsentMotionBridge] Listening on http://127.0.0.1:" + port);
            while (true) {
                Socket client = server.accept();
                Thread t = new Thread(() -> handleHttpClient(client), "MCP-HttpWorker");
                t.setDaemon(true);
                t.start();
            }
        } catch (IOException e) {
            System.err.println("[AbsentMotionBridge] Failed to bind port " + port + ": " + e.getMessage());
        }
    }

    private static void handleHttpClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(15000);
            BufferedInputStream in = new BufferedInputStream(s.getInputStream());
            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase();
            String path = parts[1];
            int qIdx = path.indexOf('?');
            if (qIdx >= 0) path = path.substring(0, qIdx);

            int contentLength = 0;
            String headerLine;
            while ((headerLine = readLine(in)) != null && !headerLine.isEmpty()) {
                int colon = headerLine.indexOf(':');
                if (colon > 0) {
                    String k = headerLine.substring(0, colon).trim().toLowerCase();
                    String v = headerLine.substring(colon + 1).trim();
                    if ("content-length".equals(k)) {
                        contentLength = Integer.parseInt(v);
                    }
                }
            }

            String bodyStr = "";
            if (contentLength > 0) {
                byte[] buf = in.readNBytes(contentLength);
                bodyStr = new String(buf, StandardCharsets.UTF_8);
            }

            JSONObject reqJson = bodyStr.trim().startsWith("{") ? new JSONObject(bodyStr) : new JSONObject();
            int status = 200;
            JSONObject resp;
            try {
                resp = dispatchApi(method, path, reqJson);
            } catch (IllegalStateException ise) {
                status = 503;
                resp = new JSONObject().put("ok", false).put("error", ise.getMessage());
            } catch (Exception ex) {
                status = 500;
                resp = new JSONObject().put("ok", false).put("error", ex.getClass().getSimpleName() + ": " + ex.getMessage());
            }

            byte[] outBytes = resp.toString().getBytes(StandardCharsets.UTF_8);
            OutputStream out = s.getOutputStream();
            String headers = "HTTP/1.1 " + status + (status == 200 ? " OK" : " Error") + "\r\n"
                    + "Content-Type: application/json; charset=utf-8\r\n"
                    + "Content-Length: " + outBytes.length + "\r\n"
                    + "Connection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.write(outBytes);
            out.flush();
        } catch (Throwable ignored) {}
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        int prev = -1;
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') {
                byte[] arr = baos.toByteArray();
                int len = (prev == '\r' && arr.length > 0) ? arr.length - 1 : arr.length;
                return new String(arr, 0, len, StandardCharsets.UTF_8);
            }
            baos.write(b);
            prev = b;
        }
        return baos.size() == 0 ? null : baos.toString(StandardCharsets.UTF_8);
    }

    private static <T> T onEdt(java.util.concurrent.Callable<T> task) throws Exception {
        if (SwingUtilities.isEventDispatchThread()) {
            return task.call();
        }
        AtomicReference<T> result = new AtomicReference<>();
        AtomicReference<Throwable> error = new AtomicReference<>();
        CountDownLatch latch = new CountDownLatch(1);
        SwingUtilities.invokeLater(() -> {
            try {
                result.set(task.call());
            } catch (Throwable t) {
                error.set(t);
            } finally {
                latch.countDown();
            }
        });
        if (!latch.await(10, TimeUnit.SECONDS)) {
            throw new RuntimeException("Timed out waiting for AbsentMotion UI thread");
        }
        if (error.get() != null) {
            if (error.get() instanceof Exception) throw (Exception) error.get();
            throw new RuntimeException(error.get());
        }
        return result.get();
    }

    private static JSONObject dispatchApi(String method, String path, JSONObject body) throws Exception {
        DeskAppState app = requireAppState();

        if ("GET".equals(method) && "/api/status".equals(path)) {
            JSONObject res = new JSONObject();
            res.put("appVersion", System.getProperty("jpackage.app-version", "5.7.1"));
            res.put("stateReady", app != null);
            res.put("exportRunning", DeskExports.INSTANCE.getRunning());
            res.put("exportProgress", DeskExports.INSTANCE.getFraction());

            if (app != null) {
                EditorState ed = app.getEditor();
                if (ed != null) {
                    res.put("openProjectId", ed.getProjectId());
                    try {
                        XmlNode sc = getEditorExportScene(ed);
                        res.put("projectTitle", sceneTitle(sc));
                    } catch (Exception ignored) {}
                    res.put("frame", ed.getFrame());
                    res.put("playing", ed.getPlaying());
                    res.put("selectedId", ed.getSelectedId() != null ? String.valueOf(ed.getSelectedId()) : JSONObject.NULL);
                    res.put("canUndo", ed.getCanUndo());
                    res.put("canRedo", ed.getCanRedo());
                    res.put("inGroup", ed.getInGroup());
                    res.put("canvasZoom", ed.getCanvasZoom());
                } else {
                    res.put("openProjectId", JSONObject.NULL);
                }
            }
            return res;
        }

        if (app == null) {
            throw new IllegalStateException("AbsentMotion UI is still initializing DeskAppState. Retry in 1 second.");
        }

        if ("GET".equals(method) && "/api/scene".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open in AbsentMotion.");
            String xml = onEdt(() -> sceneToXml(getEditorExportScene(ed)));
            return new JSONObject().put("ok", true).put("projectId", ed.getProjectId()).put("xml", xml);
        }

        if ("POST".equals(method) && "/api/scene".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open in AbsentMotion.");
            String newXml = body.getString("xml");
            String reason = body.optString("reason", "MCP Edit");
            XmlNode newNode = parseSceneXml(newXml);
            Scene boxedNewScene = boxScene(newNode);

            onEdt(() -> {
                if (ed.getInGroup()) {
                    ed.leaveGroups();
                }
                String batchKey = "mcp:" + reason + ":" + System.nanoTime();
                ed.edit(batchKey, null, (Scene current) -> boxedNewScene);
                ed.endGesture();
                return null;
            });
            return new JSONObject().put("ok", true).put("projectId", ed.getProjectId()).put("reason", reason);
        }

        if ("POST".equals(method) && "/api/open".equals(path)) {
            String projectId = body.getString("projectId");
            BuildersKt.runBlocking(
                    EmptyCoroutineContext.INSTANCE,
                    (Function2<CoroutineScope, Continuation<? super Object>, Object>) (scope, cont) -> app.openNow(projectId, cont)
            );
            return new JSONObject().put("ok", true).put("projectId", projectId);
        }

        if ("POST".equals(method) && "/api/close".equals(path)) {
            BuildersKt.runBlocking(
                    EmptyCoroutineContext.INSTANCE,
                    (Function2<CoroutineScope, Continuation<? super Object>, Object>) (scope, cont) -> app.closeEditor(cont)
            );
            return new JSONObject().put("ok", true);
        }

        if ("POST".equals(method) && "/api/playhead".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            int frame = body.getInt("frame");
            onEdt(() -> {
                ed.setFrame(frame);
                return null;
            });
            return new JSONObject().put("ok", true).put("frame", ed.getFrame());
        }

        if ("POST".equals(method) && "/api/playback".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            String action = body.optString("action", "toggle");
            boolean playing = onEdt(() -> {
                if ("play".equals(action)) ed.setPlaying(true);
                else if ("pause".equals(action)) ed.setPlaying(false);
                else ed.togglePlayback();
                return ed.getPlaying();
            });
            return new JSONObject().put("ok", true).put("playing", playing);
        }

        if ("POST".equals(method) && "/api/select".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            Long layerId = body.isNull("layerId") ? null : Long.parseLong(body.get("layerId").toString());
            onEdt(() -> {
                ed.setSelectedId(layerId);
                return null;
            });
            return new JSONObject().put("ok", true).put("selectedId", layerId != null ? String.valueOf(layerId) : JSONObject.NULL);
        }

        if ("POST".equals(method) && "/api/undo".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            onEdt(() -> {
                ed.undo();
                return null;
            });
            return new JSONObject().put("ok", true).put("canUndo", ed.getCanUndo()).put("canRedo", ed.getCanRedo());
        }

        if ("POST".equals(method) && "/api/redo".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            onEdt(() -> {
                ed.redo();
                return null;
            });
            return new JSONObject().put("ok", true).put("canUndo", ed.getCanUndo()).put("canRedo", ed.getCanRedo());
        }

        if ("POST".equals(method) && "/api/render-frame".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            String xml = onEdt(() -> sceneToXml(getEditorExportScene(ed)));
            int timeMs = body.optInt("timeMs", ed.getFrame());
            int w = body.optInt("width", 0);
            int h = body.optInt("height", 0);
            File outFile = new File(body.getString("outputPath"));
            File baseDir = new File(DesktopPlatform.INSTANCE.getDataDir(), "files/projects");
            return renderXmlToPng(xml, baseDir, outFile, timeMs, w, h, true);
        }

        if ("POST".equals(method) && "/api/step-frame".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            String action = body.optString("action", "delta");
            int deltaMs = body.optInt("deltaMs", 0);
            int newFrame = onEdt(() -> {
                switch (action) {
                    case "skip_back":
                        EditorActionsKt.skipBack(ed);
                        break;
                    case "skip_forward":
                        EditorActionsKt.skipForward(ed);
                        break;
                    case "start":
                        ed.setFrame(0);
                        break;
                    default:
                        ed.setFrame(Math.max(0, ed.getFrame() + deltaMs));
                        break;
                }
                return ed.getFrame();
            });
            return new JSONObject().put("ok", true).put("frame", newFrame);
        }

        if ("POST".equals(method) && "/api/group".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            String action = body.optString("action", "exit");
            onEdt(() -> {
                if ("enter".equals(action)) {
                    long id = Long.parseLong(body.get("layerId").toString());
                    ed.enterGroup(id);
                } else if ("leave_all".equals(action)) {
                    ed.leaveGroups();
                } else {
                    ed.exitGroup();
                }
                return null;
            });
            return new JSONObject().put("ok", true).put("inGroup", ed.getInGroup());
        }

        if ("POST".equals(method) && "/api/view".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            onEdt(() -> {
                if (body.has("canvasZoom")) ed.setCanvasZoom((float) body.getDouble("canvasZoom"));
                if (body.has("timelineZoom")) ed.setTimelineZoom((float) body.getDouble("timelineZoom"));
                if (body.has("cameraMode")) ed.setCameraMode(body.getBoolean("cameraMode"));
                return null;
            });
            return new JSONObject()
                    .put("ok", true)
                    .put("canvasZoom", ed.getCanvasZoom())
                    .put("timelineZoom", ed.getTimelineZoom())
                    .put("cameraMode", ed.getCameraMode());
        }

        if ("POST".equals(method) && "/api/action".equals(path)) {
            EditorState ed = app.getEditor();
            if (ed == null) throw new IllegalStateException("No project is currently open.");
            String action = body.getString("action");
            float durationSec = (float) body.optDouble("durationSec", 1.5);
            onEdt(() -> {
                switch (action) {
                    case "split": EditorActionsKt.split(ed); break;
                    case "trim_start": EditorActionsKt.trimStart(ed); break;
                    case "trim_end": EditorActionsKt.trimEnd(ed); break;
                    case "freeze_frame": VideoActionsKt.freezeFrame(ed, durationSec); break;
                    case "flip_h": EditorActionsKt.flip(ed, true); break;
                    case "flip_v": EditorActionsKt.flip(ed, false); break;
                    case "toggle_mask": StructureActionsKt.toggleClippingMask(ed); break;
                    case "toggle_ignore_camera": StructureActionsKt.toggleIgnoreCamera(ed); break;
                    case "ungroup": GroupActionsKt.ungroupSelected(ed); break;
                    case "extract_audio": AudioActionsKt.extractAudio(ed); break;
                    case "reverse_remap": VideoActionsKt.reverseRemap(ed); break;
                    case "stretch_end_to_playhead": VideoActionsKt.stretchEndToPlayhead(ed); break;
                    case "toggle_keyframe": EditorActionsKt.toggleKeyframe(ed); break;
                    case "select_all": EditorActionsKt.selectAll(ed); break;
                    case "deselect": EditorActionsKt.clearSelection(ed); break;
                    case "duplicate": EditorActionsKt.duplicateSelected(ed); break;
                    case "delete": EditorActionsKt.deleteSelected(ed); break;
                    case "add_null": StructureActionsKt.addNull(ed); break;
                    case "add_camera": StructureActionsKt.addCamera(ed); break;
                    case "add_light": StructureActionsKt.addLight(ed); break;
                    default: throw new IllegalArgumentException("Unknown native action: " + action);
                }
                return null;
            });
            return new JSONObject()
                    .put("ok", true)
                    .put("action", action)
                    .put("frame", ed.getFrame())
                    .put("canUndo", ed.getCanUndo());
        }

        throw new IllegalArgumentException("Unknown endpoint: " + method + " " + path);
    }
}
