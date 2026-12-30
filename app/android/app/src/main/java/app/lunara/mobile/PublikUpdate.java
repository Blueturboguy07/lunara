// Updates for an Android app that came from publikhq.com. One file, plain Java, no library, Android 7 (API 24) and newer.
// The master copy and the contract: publik-ops/android-update. In an app, change only the package line.
package app.lunara.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.Application;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.TypedArray;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.storage.StorageManager;
import android.provider.Settings;
import android.text.format.Formatter;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Asks publik for the newest version, downloads it, checks it, and gives it to Android's installer.
 * Every public call and every field belongs to the main thread, except where a comment says something else.
 */
public final class PublikUpdate {
    /** What happens now. ALLOW: the person must first allow this app to install apps. */
    public enum Step { NONE, READY, ALLOW, LOADING, INSTALLING, FAILED, UPDATED }

    /**
     * The app says true while something runs that must not stop: a recording, a call, an export, a text that is not sent.
     * It runs on the main thread, at the press on Update and again directly before the app closes. So it must answer at once.
     */
    public static BooleanSupplier busy = () -> false;

    /**
     * The app says true while the sound and the microphone that Android reports are its own, and nobody hears or keeps them.
     * A studio, for example, holds them open from its start. Then only `busy` counts, and not the sound.
     */
    public static BooleanSupplier ownSound = () -> false;

    /**
     * An app with a web view sets it to true before start(): its page comes later than the app, and until then `busy` is true.
     * So the module cannot ask, and cannot go on after the settings of Android. It does both at the first free().
     */
    public static boolean late;

    private static final String TAG = "publik-update";
    private static final long MINUTE = 60_000L;
    private static final long HOUR = 60 * MINUTE;
    private static final long PAUSE = 12 * HOUR;
    private static final long LATER = 72 * HOUR;
    /** A quiet install that did not come in this time: the card asks. */
    private static final long WAITED = 48 * HOUR;
    /**
     * The app must be away for this time before a quiet install starts: a person who only reads a code in another app
     * comes back sooner. Android can freeze an app about 60 seconds after the person left it, so not longer.
     */
    private static final long AWAY = 45_000L;
    private static final long MOST = 200L * 1024 * 1024;
    private static final Set<String> LIST_HOSTS = new HashSet<>(Arrays.asList("publikhq.com"));
    private static final Set<String> FILE_HOSTS = new HashSet<>(Arrays.asList(
            "publikhq.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"));
    /** An app from a store gets its updates from that store. */
    private static final Set<String> STORES = new HashSet<>(Arrays.asList(
            "com.android.vending", "com.amazon.venezia", "com.sec.android.app.samsungapps", "org.fdroid.fdroid"));

    private static final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, TAG);
        t.setDaemon(true);
        return t;
    });
    private static final Set<Runnable> listeners = new CopyOnWriteArraySet<>();
    private static final Runnable quiet = PublikUpdate::installQuietly;
    private static final Runnable giveUp = PublikUpdate::noAnswer;

    private static Handler main;
    private static Application app;
    private static String slug;
    private static SharedPreferences saved;
    private static boolean on;
    private static volatile Offer offer;
    private static Step step = Step.NONE;
    private static String text; // one sentence for the card
    private static String answer; // one sentence for the settings page
    private static int progress;
    private static boolean checking;
    private static boolean byHand; // the person asked for the last check
    private static boolean pressed; // the person pressed Update
    private static JSONObject updated; // the version that is new since the last start
    private static boolean updatedSeen;
    private static long due; // when `quiet` must run
    private static int started;
    private static boolean resumed;
    private static Activity top;

    private PublikUpdate() {}

    // ---- What an app calls ----

    /** Call it in Application.onCreate. `name` is the slug of the app on publikhq.com. */
    public static void start(Application application, String name) {
        if (app != null) return;
        app = application;
        slug = name;
        main = new Handler(Looper.getMainLooper());
        saved = app.getSharedPreferences("publik_update", Context.MODE_PRIVATE);
        on = !STORES.contains(String.valueOf(installer()));
        if (!on) return;
        offer = usable(Offer.read(saved.getString("list", null)));
        if (offer != null) step = System.currentTimeMillis() - saved.getLong("wanted", 0) < 10 * MINUTE ? Step.ALLOW : Step.READY;
        try {
            JSONObject last = new JSONObject(saved.getString("installed", "{}"));
            if (last.optLong("code") == ownCode()) updated = last;
        } catch (JSONException e) { /* no update before */ }
        worker.execute(PublikUpdate::cleanFolder);
        app.registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
            @Override public void onActivityStarted(Activity a) { top = a; if (started++ == 0) front(); }
            @Override public void onActivityResumed(Activity a) {
                top = a;
                resumed = true;
                if (step == Step.ALLOW && allowed() && !late) update(); // back from the settings of Android
                changed();
            }
            @Override public void onActivityPaused(Activity a) { resumed = false; }
            @Override public void onActivityStopped(Activity a) { if (top == a) top = null; if (--started == 0) away(AWAY); }
            @Override public void onActivityCreated(Activity a, Bundle b) {}
            @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
            @Override public void onActivityDestroyed(Activity a) {}
        });
    }

    /** false: the app came from a store. Then show no settings for updates. */
    public static boolean offered() { return on; }

    /** An app with a web view calls it each time when its page has become free. What had to wait for the page goes on. */
    public static void free() {
        late = false;
        if (!on || started == 0) return;
        if (step == Step.ALLOW && allowed()) update();
        ask(false);
        prepare();
    }

    /** The button "Check for updates". The answer comes in line() and on the card. */
    public static void check() { ask(true); }

    /** The button "Update", and "Open settings" when Android must allow it first. */
    public static void update() {
        if (!on || offer == null || step == Step.LOADING || step == Step.INSTALLING) return;
        text = mustStay();
        if (text != null) {
            step = Step.READY;
            saved.edit().remove("wanted").apply();
        } else if (allowed()) {
            install(true);
            return;
        } else if (step != Step.ALLOW) {
            step = Step.ALLOW;
        } else if (top != null && Build.VERSION.SDK_INT >= 26) {
            saved.edit().putLong("wanted", System.currentTimeMillis()).apply();
            try {
                top.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())));
            } catch (RuntimeException e) { // a phone without this page
                top.startActivity(new Intent(Settings.ACTION_SETTINGS));
            }
        }
        changed();
    }

    /** The button "Later": three days of silence for this version. */
    public static void later() {
        if (offer == null) return;
        saved.edit().putString("later", offer.version).putLong("laterUntil", System.currentTimeMillis() + LATER).remove("wanted").apply();
        step = Step.READY;
        text = null;
        changed();
    }

    /** The button "OK" of "Updated to X" and of a failure. */
    public static void ok() {
        if (updated != null) {
            updated = null;
            saved.edit().remove("installed").apply();
        } else if (step == Step.FAILED) {
            step = offer == null ? Step.NONE : Step.READY;
        }
        changed();
    }

    /** The switch "Update automatically". */
    public static boolean automatic() { return saved.getBoolean("automatic", true); }

    public static void setAutomatic(boolean yes) {
        saved.edit().putBoolean("automatic", yes).apply();
        prepare();
        changed();
    }

    /** One sentence under the switch. It says when Android still asks. */
    public static String automaticDetail() {
        return app.getString(Build.VERSION.SDK_INT >= 31 && allowed()
                ? R.string.publik_update_automatic_quiet : R.string.publik_update_automatic_asks, label());
    }

    /** One sentence for the settings page: the version, or the answer of the last check. */
    public static String line() {
        return checking && byHand ? app.getString(R.string.publik_update_checking)
                : answer != null ? answer : app.getString(R.string.publik_update_current, ownVersion());
    }

    /** `run` runs on the main thread after each change. */
    public static void listen(Runnable run) { listeners.add(run); }

    public static void unlisten(Runnable run) { listeners.remove(run); }

    /** true: show the card. `always` is for the settings page: the card is there also when no question is needed. */
    public static boolean visible(boolean always) {
        if (!on) return false;
        if (updated != null) return true;
        if (step == Step.NONE || offer == null && step != Step.FAILED) return false;
        if (step != Step.READY) return true;
        return !refused() && !later(offer) && (always || text != null || !canBeQuiet() || metered() || waited());
    }

    public static Step step() { return updated != null ? Step.UPDATED : step; }

    public static String title() {
        if (updated != null) return app.getString(R.string.publik_update_done, updated.optString("version"));
        if (step == Step.FAILED) return app.getString(R.string.publik_update_failed);
        if (offer == null) return "";
        return app.getString(step == Step.LOADING ? R.string.publik_update_loading
                : step == Step.INSTALLING ? R.string.publik_update_installing : R.string.publik_update_ready, offer.version);
    }

    public static String detail() {
        if (updated != null) return updated.optString("notes");
        if (step == Step.ALLOW) return app.getString(R.string.publik_update_allow, label());
        if (step == Step.INSTALLING) return app.getString(R.string.publik_update_closes, label());
        if (text != null) return text;
        if (step != Step.READY || offer == null) return "";
        if (offer.file().exists() || !metered() || !online()) return offer.notes;
        return (offer.notes + "\n" + app.getString(R.string.publik_update_mobile_data, Formatter.formatShortFileSize(app, offer.size))).trim();
    }

    /** For an app with a web view: everything that its own card and its own settings page need. */
    public static JSONObject state() {
        try {
            return new JSONObject().put("offered", on).put("card", visible(false)).put("settings", visible(true)).put("step", step().name().toLowerCase(Locale.ROOT))
                    .put("title", title()).put("detail", detail()).put("progress", progress).put("line", line())
                    .put("version", offer == null ? JSONObject.NULL : offer.version)
                    .put("automatic", automatic()).put("automaticDetail", automaticDetail());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- When ----

    private static void front() {
        main.removeCallbacks(quiet);
        if (updatedSeen) updated = null;
        ask(false);
        prepare();
    }

    private static void ask(boolean person) {
        if (!on || checking || step == Step.LOADING || step == Step.INSTALLING) return;
        long now = System.currentTimeMillis();
        long next = saved.getLong("next", 0);
        // A date that is too far away comes from a clock that was wrong.
        if (!person && (now < next && next - now <= PAUSE || !calm())) return;
        checking = true;
        byHand = person;
        if (person) saved.edit().remove("later").remove("refused").remove("asks").apply();
        changed();
        worker.execute(() -> {
            String list = null;
            Offer found = null;
            long wait = PAUSE;
            int say = R.string.publik_update_none;
            try {
                list = readList();
                found = Offer.read(list);
                if (list != null && found == null) Log.i(TAG, "the list is not usable");
                if (found != null && usable(found) == null) { found = null; say = R.string.publik_update_newest; }
            } catch (Refused e) {
                Log.i(TAG, "refused: " + e.getMessage());
            } catch (IOException | RuntimeException e) {
                Log.i(TAG, "no answer: " + e.getClass().getSimpleName());
                wait = e instanceof NoList ? HOUR : 0;
                say = R.string.publik_update_unreachable;
            }
            final String json = list;
            final Offer newest = found;
            final long until = wait == 0 ? 0 : System.currentTimeMillis() + wait;
            final int sentence = say;
            main.post(() -> {
                checking = false;
                saved.edit().putLong("next", until).apply();
                boolean unreachable = sentence == R.string.publik_update_unreachable;
                // The person pressed Update while the question was out: that update goes on.
                if (!unreachable && step != Step.LOADING && step != Step.INSTALLING) {
                    boolean same = newest != null && offer != null && newest.sha256.equals(offer.sha256);
                    offer = newest;
                    if (!same || step != Step.ALLOW) step = newest == null ? Step.NONE : Step.READY;
                    text = null;
                    saved.edit().putString("list", newest == null ? null : json).apply();
                    if (!same) saved.edit().putLong("since", System.currentTimeMillis()).apply();
                    if (newest != null) Log.i(TAG, "found " + newest.version);
                }
                answer = !person || newest != null ? null : unreachable ? app.getString(sentence) : app.getString(sentence, ownVersion());
                changed();
                prepare();
            });
        });
    }

    /** Downloads the file before anybody presses Update, when the switch is on and the network costs nothing. */
    private static void prepare() {
        final Offer o = offer;
        if (o == null || step != Step.READY || !automatic() || refused() || later(o) || metered() || !calm()) return;
        if (o.file().exists()) { if (started == 0) away(AWAY); return; }
        final boolean say = byHand;
        worker.execute(() -> {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            try {
                if (full(o)) throw new IOException("no space");
                fetch(o);
                main.post(() -> { if (started == 0) away(AWAY); changed(); });
            } catch (Refused e) {
                main.post(() -> refuse(o, e, say));
            } catch (IOException | RuntimeException e) {
                Log.i(TAG, "the quiet download stopped: " + e.getClass().getSimpleName());
            } finally {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DEFAULT);
            }
        });
    }

    private static void away(long wait) {
        main.removeCallbacks(quiet);
        due = SystemClock.uptimeMillis() + wait;
        if (offer != null) main.postDelayed(quiet, wait);
    }

    /** The app is away: installs the file that is already here. */
    private static void installQuietly() {
        if (started > 0 || offer == null || step != Step.READY && step != Step.ALLOW || refused() || later(offer) || !canBeQuiet() || !offer.file().exists()) return;
        // Late: Android froze the app and wakes it now, perhaps because the person comes back.
        if (SystemClock.uptimeMillis() - due > 10_000L) away(AWAY);
        else if (gone()) install(false);
        else away(5 * MINUTE);
    }

    // ---- Install ----

    private static void install(boolean person) {
        final Offer o = offer;
        pressed = person;
        step = Step.LOADING;
        if (!o.file().exists()) progress = 0;
        text = null;
        saved.edit().remove("wanted").apply();
        changed();
        worker.execute(() -> {
            try {
                if (full(o)) throw new IOException("no space");
                File file = fetch(o);
                checkApp(file);
                main.post(() -> { step = Step.INSTALLING; changed(); });
                give(file, o, person);
                main.post(() -> { main.removeCallbacks(giveUp); main.postDelayed(giveUp, 90_000L); });
            } catch (NotNow e) {
                main.post(() -> notNow(e.getMessage()));
            } catch (Refused e) {
                main.post(() -> refuse(o, e, person));
            } catch (IOException | RuntimeException e) {
                Log.i(TAG, "the update stopped: " + e);
                int why = full(o) ? R.string.publik_update_full : R.string.publik_update_stopped;
                main.post(() -> stopped(why));
            }
        });
    }

    /** Something began after the press on Update, or the person came back during a quiet install. The file stays here. */
    private static void notNow(String why) {
        Log.i(TAG, "not now");
        stopped(0);
        if (pressed) text = why;
        if (started == 0) away(5 * MINUTE);
        changed();
    }

    /** The file is not the right one. This version stays quiet until publik names another file. */
    private static void refuse(Offer o, Refused why, boolean say) {
        Log.i(TAG, "refused: " + why.getMessage());
        saved.edit().putString("refused", o.sha256).remove("installed").apply();
        step = say ? Step.FAILED : Step.READY;
        changed();
    }

    private static void stopped(int sentence) {
        if (step != Step.LOADING && step != Step.INSTALLING) return;
        saved.edit().remove("installed").apply();
        step = offer == null ? Step.NONE : Step.READY;
        text = sentence == 0 || !pressed ? null : app.getString(sentence);
        changed();
    }

    /** Android gave no answer, for example because the person closed its question in another way. */
    private static void noAnswer() {
        if (step != Step.INSTALLING) return;
        if (!resumed) { main.postDelayed(giveUp, 90_000L); return; }
        stopped(0);
        worker.execute(PublikUpdate::dropSessions);
    }

    /** Not on the main thread. The file goes to Android only when its bytes are still the right ones. */
    @SuppressLint("RequestInstallPackagesPolicy")
    private static void give(File file, Offer o, boolean person) throws IOException {
        dropSessions();
        PackageInstaller installer = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(app.getPackageName());
        p.setSize(file.length());
        if (Build.VERSION.SDK_INT >= 26) p.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(p);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(file); OutputStream out = session.openWrite("app.apk", 0, file.length())) {
                if (!copy(in, out, o.size, n -> {}).equals(o.sha256)) throw new Refused("the file changed on the phone");
                session.fsync(out);
            }
            saved.edit().putString("installed", new JSONObject().put("code", archive(file).code).put("version", o.version).put("notes", o.notes).toString()).commit();
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            IntentSender to = PendingIntent.getBroadcast(app, id, new Intent(app, Answer.class), flags).getIntentSender();
            // Android can close the app from here on. The question and the commit are one step on the main thread, so nothing begins between them.
            FutureTask<String> last = new FutureTask<>(() -> {
                String stay = person ? mustStay() : gone() ? null : "";
                if (stay == null) session.commit(to);
                return stay;
            });
            main.post(last);
            String why = last.get();
            if (why != null) throw new NotNow(why);
            Log.i(TAG, "gave " + o.version + " to Android");
        } catch (JSONException | InterruptedException | ExecutionException e) {
            drop(id);
            throw new IOException(e);
        } catch (IOException | RuntimeException e) {
            drop(id);
            throw e;
        }
    }

    private static void dropSessions() {
        for (PackageInstaller.SessionInfo s : app.getPackageManager().getPackageInstaller().getMySessions()) drop(s.getSessionId());
    }

    private static void drop(int id) {
        try {
            app.getPackageManager().getPackageInstaller().abandonSession(id);
        } catch (RuntimeException e) { /* it is gone already */ }
    }

    /** The answer of Android. It is in the manifest with android:exported="false", so only Android and this app can send it. */
    public static final class Answer extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            Log.i(TAG, "Android says " + status + " " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            if (app == null || status == PackageInstaller.STATUS_SUCCESS) return;
            boolean question = status == PackageInstaller.STATUS_PENDING_USER_ACTION;
            if (question && pressed && top != null) {
                top.startActivity(intent.getParcelableExtra(Intent.EXTRA_INTENT));
                return;
            }
            if (question) drop(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0)); // nobody is here to answer
            // A quiet install that did not work: from now on the card asks for this version.
            if (!pressed && offer != null) saved.edit().putString("asks", offer.sha256).apply();
            stopped(question || status == PackageInstaller.STATUS_FAILURE_ABORTED ? 0
                    : status == PackageInstaller.STATUS_FAILURE_STORAGE ? R.string.publik_update_full : R.string.publik_update_failed);
        }
    }

    // ---- The list and the file. Not on the main thread. ----

    /** What publik says about the newest version. */
    static final class Offer {
        final String version, url, sha256, notes;
        final long code, size;
        final int minSdk;

        private Offer(JSONObject o) {
            version = o.optString("version");
            url = o.optString("url");
            sha256 = o.optString("sha256").toLowerCase(Locale.ROOT);
            code = o.isNull("versionCode") ? 0 : o.optLong("versionCode");
            size = o.optLong("size");
            minSdk = o.isNull("minSdk") ? 0 : o.optInt("minSdk");
            String n = o.isNull("notes") ? "" : o.optString("notes").trim();
            notes = n.length() > 200 ? n.substring(0, 199).trim() + "…" : n;
        }

        /** null when the list is missing or when a value is wrong. */
        static Offer read(String json) {
            if (json == null) return null;
            try {
                Offer o = new Offer(new JSONObject(json));
                boolean good = o.version.matches("\\d{1,9}(\\.\\d{1,9}){0,3}") && o.sha256.matches("[0-9a-f]{64}") && o.size > 0 && o.size <= MOST && !o.url.isEmpty();
                return good ? o : null;
            } catch (JSONException e) {
                return null;
            }
        }

        File file() { return new File(folder(), sha256 + ".apk"); }
    }

    /** true when `a` is newer than `b`. It compares numbers: 0.1.10 is newer than 0.1.9. */
    static boolean newer(String a, String b) {
        String[] x = a.split("[^0-9]+"), y = b.replaceFirst("^[^0-9]+", "").split("[-+ ]")[0].split("[^0-9]+");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long m = i < x.length && !x[i].isEmpty() ? Long.parseLong(x[i]) : 0, n = i < y.length && !y[i].isEmpty() ? Long.parseLong(y[i]) : 0;
            if (m != n) return m > n;
        }
        return false;
    }

    /** `test` is the address of a test server, else null. */
    static boolean allowed(URL url, Set<String> hosts, String test) {
        if (test != null && url.toString().startsWith(test + "/")) return true;
        return "https".equalsIgnoreCase(url.getProtocol()) && (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null
                && hosts.contains(url.getHost().toLowerCase(Locale.ROOT));
    }

    static final class Refused extends IOException {
        Refused(String why) { super(why); }
    }

    private static final class NoList extends IOException {}

    private static final class NotNow extends IOException {
        NotNow(String why) { super(why); }
    }

    private static Offer usable(Offer o) {
        return o != null && newer(o.version, ownVersion()) && (o.code == 0 || o.code > ownCode()) && o.minSdk <= Build.VERSION.SDK_INT ? o : null;
    }

    /** null: publik has no list for this app. */
    private static String readList() throws IOException {
        String test = testAddress();
        HttpURLConnection c = open((test == null ? "https://publikhq.com" : test) + "/api/updates/" + slug + "/android.json", LIST_HOSTS);
        try {
            if (c.getResponseCode() == 404) return null;
            if (c.getResponseCode() != 200) throw new NoList();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) { copy(in, all, 65_536, n -> {}); }
            return all.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** The checked file. It downloads the file only when it is not here yet. */
    private static File fetch(Offer o) throws IOException {
        File file = o.file(), part = new File(folder(), "part");
        if (file.exists()) return file;
        cleanFolder();
        folder().mkdirs();
        HttpURLConnection c = open(o.url, FILE_HOSTS);
        try {
            if (c.getResponseCode() != 200) throw new IOException("answer " + c.getResponseCode());
            long said = c.getContentLength();
            if (said >= 0 && said != o.size) throw new Refused("the size is " + said + ", not " + o.size);
            String sha;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                sha = copy(in, out, o.size, n -> main.post(() -> { progress = n; if (step == Step.LOADING) changed(); }));
            }
            if (part.length() < o.size) throw new IOException("the download ended early");
            if (!sha.equals(o.sha256)) throw new Refused("another sha256");
            checkApp(part);
            if (!part.renameTo(file)) throw new IOException("no name for the file");
            Log.i(TAG, "downloaded " + o.version);
            return file;
        } finally {
            c.disconnect();
            part.delete();
        }
    }

    private static HttpURLConnection open(String address, Set<String> hosts) throws IOException {
        URL url = new URL(address);
        for (int i = 0; i < 6; i++) {
            if (!allowed(url, hosts, testAddress())) throw new Refused("the address " + url.getProtocol() + "://" + url.getHost());
            HttpURLConnection c = connect(url);
            int code = c.getResponseCode();
            if (code < 301 || code > 308 || code > 303 && code < 307) return c;
            String to = c.getHeaderField("Location");
            c.disconnect();
            if (to == null) throw new IOException("a redirect to nowhere");
            url = new URL(url, to);
        }
        throw new IOException("too many redirects");
    }

    /** The question says nothing about the person: no cookie of a web view, no model of the phone. */
    static HttpURLConnection connect(URL url) throws IOException {
        HttpURLConnection c;
        synchronized (PublikUpdate.class) {
            CookieHandler cookies = CookieHandler.getDefault();
            CookieHandler.setDefault(null);
            try { c = (HttpURLConnection) url.openConnection(); } finally { CookieHandler.setDefault(cookies); }
        }
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setRequestProperty("User-Agent", "publik-update");
        c.setRequestProperty("Accept-Encoding", "identity");
        return c;
    }

    /** Copies at most `most` bytes and gives their sha256. `percent` gets each new number from 1 to 100. */
    static String copy(InputStream in, OutputStream out, long most, IntConsumer percent) throws IOException {
        try {
            MessageDigest sum = MessageDigest.getInstance("SHA-256");
            byte[] some = new byte[65_536];
            long all = 0;
            int told = 0;
            for (int n; (n = in.read(some)) > 0; ) {
                all += n;
                if (all > most) throw new Refused("more than " + most + " bytes");
                sum.update(some, 0, n);
                out.write(some, 0, n);
                int now = (int) (all * 100 / most);
                if (now > told) percent.accept(told = now);
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : sum.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private static final class App {
        String name;
        long code;
        Set<Object> signers;
    }

    /** The package name, the signing certificate and the version must fit before Android gets the file. */
    private static void checkApp(File file) throws IOException {
        App apk = archive(file), own = read(own(PackageManager.GET_SIGNATURES));
        if (apk == null) throw new Refused("the file is not an app");
        if (!apk.name.equals(own.name)) throw new Refused("another app");
        if (apk.code <= own.code) throw new Refused("versionCode " + apk.code + " is not higher than " + own.code);
        if (own.signers.isEmpty() || !apk.signers.equals(own.signers)) throw new Refused("another signing certificate");
    }

    @SuppressLint("PackageManagerGetSignatures") // It compares the complete sets, and Android checks the certificate again.
    private static App archive(File file) {
        PackageInfo p = app.getPackageManager().getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNATURES);
        return p == null ? null : read(p);
    }

    private static App read(PackageInfo p) {
        App a = new App();
        a.name = p.packageName;
        a.code = Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        a.signers = new HashSet<>(p.signatures == null ? Arrays.asList() : Arrays.asList((Object[]) p.signatures));
        return a;
    }

    private static File folder() { return new File(app.getCacheDir(), "publik-update"); }

    /** Deletes every file that is not the file of the version that waits. */
    private static void cleanFolder() {
        Offer o = offer;
        File[] files = folder().listFiles();
        if (files != null) for (File f : files) if (o == null || !f.equals(o.file())) f.delete();
    }

    /** true: no room for the download and for the copy that Android makes of it. Not on the main thread. */
    private static boolean full(Offer o) {
        long free = app.getCacheDir().getUsableSpace();
        if (Build.VERSION.SDK_INT >= 26) {
            try { // Android keeps a part of the storage free, and its installer obeys that.
                StorageManager disk = (StorageManager) app.getSystemService(Context.STORAGE_SERVICE);
                free = Math.min(free, disk.getAllocatableBytes(disk.getUuidForPath(app.getCacheDir())));
            } catch (IOException | RuntimeException e) { /* then only the free bytes count */ }
        }
        return free < (o.file().exists() ? 1 : 2) * o.size;
    }

    /** Only a debuggable build can ask another server: adb shell setprop debug.publik.update http://10.0.2.2:8787 */
    private static String testAddress() {
        if ((app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return null;
        try (InputStream in = new ProcessBuilder("getprop", "debug.publik.update").start().getInputStream()) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            copy(in, all, 200, n -> {});
            String address = all.toString("UTF-8").trim();
            return address.startsWith("http") ? address : null;
        } catch (IOException e) {
            return null;
        }
    }

    // ---- What is true now ----

    private static boolean later(Offer o) {
        return o.version.equals(saved.getString("later", null)) && System.currentTimeMillis() < saved.getLong("laterUntil", 0);
    }

    /** The person did not get this version for two days, for example because the app never stayed away for 45 seconds. */
    private static boolean waited() { return Math.abs(System.currentTimeMillis() - saved.getLong("since", 0)) > WAITED; }

    private static boolean refused() { return offer != null && offer.sha256.equals(saved.getString("refused", null)); }

    /** Android 12 and newer can update this app with no question, when the person allowed this app to install apps. */
    private static boolean canBeQuiet() {
        return Build.VERSION.SDK_INT >= 31 && automatic() && allowed() && offer != null && !offer.sha256.equals(saved.getString("asks", null));
    }

    private static boolean allowed() {
        return Build.VERSION.SDK_INT < 26 || app.getPackageManager().canRequestPackageInstalls();
    }

    private static boolean online() {
        ConnectivityManager net = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
        return net != null && net.getActiveNetwork() != null;
    }

    /** Also true while there is no network. */
    private static boolean metered() {
        ConnectivityManager net = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
        return net == null || net.isActiveNetworkMetered();
    }

    private static boolean inCall() {
        AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && audio.getMode() != AudioManager.MODE_NORMAL;
    }

    /** Any sound and any open microphone: Android does not say which app it is. */
    private static boolean sound() {
        if (ownSound.getAsBoolean()) return false;
        AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && (audio.isMusicActive() || !audio.getActiveRecordingConfigurations().isEmpty());
    }

    /** Why the app must not close now, as a sentence for the card. null: a person who pressed Update can have it. */
    private static String mustStay() {
        if (busy.getAsBoolean() || inCall()) return app.getString(R.string.publik_update_busy, label());
        return sound() ? app.getString(R.string.publik_update_sound) : null;
    }

    /** The person is away and nothing runs: the app can close with no question. */
    private static boolean gone() { return started == 0 && SystemClock.uptimeMillis() >= due && calm() && ownScreens(); }

    /** No call, no recording, no sound, no work of the app that Android shows in a notification. */
    private static boolean calm() {
        if (mustStay() != null) return false;
        ActivityManager tasks = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
        for (ActivityManager.RunningServiceInfo s : tasks.getRunningServices(100)) {
            if (s.foreground && s.service.getPackageName().equals(app.getPackageName())) return false;
        }
        return true;
    }

    /** false while a page of another app stands on this app, for example the list of pictures. The person comes back from it. */
    private static boolean ownScreens() {
        try {
            for (ActivityManager.AppTask t : ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getAppTasks()) {
                ComponentName page = t.getTaskInfo().topActivity;
                if (page != null && !page.getPackageName().equals(app.getPackageName())) return false;
            }
        } catch (RuntimeException e) { /* the task ended in this moment */ }
        return true;
    }

    private static String installer() {
        try {
            PackageManager pm = app.getPackageManager();
            return Build.VERSION.SDK_INT >= 30 ? pm.getInstallSourceInfo(app.getPackageName()).getInstallingPackageName() : pm.getInstallerPackageName(app.getPackageName());
        } catch (PackageManager.NameNotFoundException | RuntimeException e) {
            return null;
        }
    }

    private static PackageInfo own(int flags) {
        try {
            return app.getPackageManager().getPackageInfo(app.getPackageName(), flags);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String ownVersion() { return String.valueOf(own(0).versionName); }

    private static long ownCode() { return read(own(0)).code; }

    private static String label() { return app.getApplicationInfo().loadLabel(app.getPackageManager()).toString(); }

    private static void changed() { for (Runnable r : listeners) r.run(); }

    // ---- The card ----

    /** One quiet card. It is invisible (GONE) while there is nothing to say. Put it on the main page and on the settings page. */
    @SuppressLint("ViewConstructor")
    public static final class Card extends LinearLayout {
        private final boolean always;
        private final TextView title, detail;
        private final ProgressBar bar;
        private final Button no, yes;
        private final Runnable draw = this::draw;

        /** With the text color of the theme. */
        public Card(Context context, boolean always) { this(context, always, ink(context)); }

        public Card(Context context, boolean always, int ink) {
            super(context);
            this.always = always;
            setOrientation(VERTICAL);
            GradientDrawable shape = new GradientDrawable();
            shape.setColor(ink & 0xFFFFFF | 0x14000000);
            shape.setCornerRadius(dp(12));
            setBackground(new InsetDrawable(shape, dp(12), dp(6), dp(12), dp(6)));
            setPadding(dp(26), dp(16), dp(20), dp(10));
            title = words(15, ink);
            title.setTypeface(title.getTypeface(), Typeface.BOLD);
            title.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
            detail = words(14, ink);
            detail.setPadding(0, dp(4), 0, 0);
            bar = new ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal);
            addView(bar, new LayoutParams(LayoutParams.MATCH_PARENT, dp(24)));
            LinearLayout row = new LinearLayout(context);
            row.setGravity(Gravity.END);
            no = button(row, ink, android.R.attr.borderlessButtonStyle);
            yes = button(row, ink, android.R.attr.buttonStyle);
            addView(row, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
            no.setText(R.string.publik_update_later);
            no.setOnClickListener(v -> later());
            yes.setOnClickListener(v -> { if (step() == Step.UPDATED || step() == Step.FAILED) ok(); else update(); });
            setVisibility(GONE);
        }

        private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

        private TextView words(int size, int ink) {
            TextView t = new TextView(getContext());
            t.setTextSize(size);
            t.setTextColor(ink);
            addView(t);
            return t;
        }

        private Button button(LinearLayout row, int ink, int style) {
            Button b = new Button(getContext(), null, style);
            b.setAllCaps(false);
            if (style == android.R.attr.borderlessButtonStyle) b.setTextColor(ink);
            row.addView(b, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
            return b;
        }

        @SuppressLint("ResourceType")
        private static int ink(Context context) {
            TypedArray a = context.obtainStyledAttributes(new int[] {android.R.attr.textColorPrimary});
            try { return a.getColor(0, 0xFF808080); } finally { a.recycle(); }
        }

        @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); listen(draw); draw(); }

        @Override protected void onDetachedFromWindow() { unlisten(draw); super.onDetachedFromWindow(); }

        private void draw() {
            boolean show = visible(always);
            // A new card does not appear during a recording, a call or sound. An answer to a press on Update (`text`) does:
            // Android 11 closes the app when the person allows it to install apps, so this card can be a new one.
            if (show && getVisibility() != VISIBLE && !always && step() == Step.READY && text == null && !calm()) show = false;
            setVisibility(show ? VISIBLE : GONE);
            if (!show) return;
            Step now = step();
            boolean works = now == Step.LOADING || now == Step.INSTALLING;
            put(title, title());
            put(detail, detail());
            detail.setVisibility(detail().isEmpty() ? GONE : VISIBLE);
            bar.setVisibility(works ? VISIBLE : GONE);
            bar.setIndeterminate(now == Step.INSTALLING);
            bar.setProgress(progress);
            no.setVisibility(now == Step.READY || now == Step.ALLOW ? VISIBLE : GONE);
            yes.setVisibility(works ? GONE : VISIBLE);
            yes.setText(now == Step.UPDATED || now == Step.FAILED ? R.string.publik_update_ok
                    : now == Step.ALLOW ? R.string.publik_update_open_settings : R.string.publik_update_now);
            if (now == Step.UPDATED && !updatedSeen) { // It says it one time.
                updatedSeen = true;
                saved.edit().remove("installed").apply();
            }
        }

        private static void put(TextView view, String words) { if (!words.contentEquals(view.getText())) view.setText(words); }
    }
}
