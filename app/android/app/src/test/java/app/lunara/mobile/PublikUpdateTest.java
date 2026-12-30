package app.lunara.mobile;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import org.junit.Test;

/** The rules of an update that need no phone. No test calls the real server. */
public class PublikUpdateTest {

    private static boolean ok(String url) throws Exception {
        return PublikUpdate.allowed(new URL(url), new HashSet<>(Arrays.asList("publikhq.com", "github.com")), null);
    }

    @Test
    public void numbersAreComparedNotLetters() {
        assertTrue(PublikUpdate.newer("0.2.12", "0.2.9"));
        assertFalse(PublikUpdate.newer("0.2.9", "0.2.12"));
        assertFalse(PublikUpdate.newer("0.2.11", "0.2.11"));
    }

    @Test
    public void onlyHttpsAndOnlyTheNamedHosts() throws Exception {
        assertTrue(ok("https://github.com/x.apk"));
        for (String bad : new String[] { "http://github.com/x.apk", "https://github.com.evil.com/x.apk", "https://github.com@evil.com/x.apk" }) {
            assertFalse(bad, ok(bad));
        }
    }

    @Test
    public void aCopyGivesTheSha256AndStopsAtTheSize() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", PublikUpdate.copy(new ByteArrayInputStream("abc".getBytes()), out, 3, percent -> {}));
        assertArrayEquals("abc".getBytes(), out.toByteArray());
        assertThrows(PublikUpdate.Refused.class, () -> PublikUpdate.copy(new ByteArrayInputStream("abcd".getBytes()), new ByteArrayOutputStream(), 3, percent -> {}));
    }
}
