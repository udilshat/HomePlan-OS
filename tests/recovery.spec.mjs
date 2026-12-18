import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
const key = "areaplan-lite-v1";
async function boot(page) {
  await page.goto("/__hp020__/");
  await page
    .locator("#confirmStorageTransition,.brand-title,h1")
    .first()
    .waitFor();
  if (await page.locator("#confirmStorageTransition").isVisible())
    await page.locator("#confirmStorageTransition").click();
  await expect(page.locator(".brand-title")).toHaveText("HomePlan OS");
}
const project = () => ({
  id: "synthetic",
  name: "Тест",
  rooms: [],
  defects: [],
  utilities: [],
  acceptance: { criteria: [] },
});
const backup = () => ({
  version: 1.3,
  activeId: "synthetic",
  projects: [project()],
});
async function attempt(page, data) {
  return page.evaluate(async (data) => {
    try {
      await window.__hpStorage.importBackupV12(
        new File([JSON.stringify(data)], "synthetic.json"),
      );
      return null;
    } catch (e) {
      return e.message;
    }
  }, data);
}
async function read(page) {
  return page.evaluate((k) => localStorage.getItem(k), key);
}
test("transition does not write metadata before confirmation", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#confirmStorageTransition")).toBeVisible();
  expect(await read(page)).toBeNull();
  await page.locator("#confirmStorageTransition").click();
  await expect(page.locator(".brand-title")).toBeVisible();
});
for (const version of [1, 1.1, 1.2, 1.3])
  test(`legacy ${version}: measured room and media round-trip`, async ({
    page,
  }) => {
    await boot(page);
    page.on("dialog", (d) => d.accept());
    const data = backup();
    data.version = version;
    data.extra = { preserved: "yes" };
    data.projects[0].rooms = [
      {
        id: "room",
        name: "Комната",
        shape: "rectangle",
        rectangle: { length: "5,0", width: "4", checks: ["", "", "", ""] },
      },
    ];
    const image = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 2;
      return c.toDataURL();
    });
    if (version >= 1.1)
      data.projects[0].planImage = {
        name: "План",
        width: 2,
        height: 2,
        data: image,
      };
    if (version >= 1.2)
      data.projects[0].defects = [
        {
          id: "defect",
          description: "Фото",
          roomId: "room",
          photos: [{ id: "photo", name: "synthetic.png", data: image }],
        },
      ];
    expect(await attempt(page, data)).toBeNull();
    await page.reload();
    await expect(page.locator(".brand-title")).toBeVisible();
    const saved = JSON.parse(await read(page));
    expect(saved.schemaVersion).toBe(1);
    expect(saved.extra).toEqual(data.extra);
    expect(saved.projects[0].rooms[0].rectangle.length).toBe("5,0");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('[data-action="backup"]').click(),
    ]);
    const { readFile } = await import("node:fs/promises");
    const exported = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(exported.extra).toEqual(data.extra);
    if (version >= 1.1) expect(exported.projects[0].planImage.data).toBe(image);
    if (version >= 1.2)
      expect(exported.projects[0].defects[0].photos[0].data).toBe(image);
  });
for (const variant of [
  "null-wall",
  "checks-string",
  "wrong-photos",
  "null-project",
  "bad-room-ref",
  "bad-project-ref",
  "schema",
  "duplicate",
  "invalid-image",
])
  test(`reject ${variant} before writes`, async ({ page }) => {
    await boot(page);
    const before = await read(page),
      data = backup(),
      p = data.projects[0];
    if (variant === "null-wall") p.rooms = [{ id: "r", name: "Комната", walls: [null] }];
    if (variant === "checks-string")
      p.rooms = [{ id: "r", name: "Комната", rectangle: { checks: "bad" } }];
    if (variant === "wrong-photos")
      p.defects = [{ id: "d", description: "d", photos: {} }];
    if (variant === "null-project") data.projects = [null];
    if (variant === "bad-room-ref")
      p.defects = [{ id: "d", description: "d", roomId: "missing" }];
    if (variant === "bad-project-ref")
      p.defects = [{ id: "d", description: "d", projectId: "wrong" }];
    if (variant === "schema") data.schemaVersion = 999;
    if (variant === "duplicate") p.rooms = [{ id: "r" }, { id: "r" }];
    if (variant === "invalid-image")
      p.planImage = { data: "data:image/png;base64,AAAA" };
    const error = await attempt(page, data);
    expect(error).toBeTruthy();
    const expectedPath = {"null-wall":"walls", "checks-string":"checks", "wrong-photos":"photos", "null-project":"projects", "bad-room-ref":"roomId", "bad-project-ref":"projectId", "schema":"schemaVersion", "duplicate":"rooms.id"}[variant];
    if (expectedPath) expect(error).toContain(expectedPath);
    expect(await read(page)).toBe(before);
    await page.reload();
    await expect(page.locator(".brand-title")).toBeVisible();
  });
test("two new clients: second cannot write; first remains usable", async ({
  page,
  context,
}) => {
  await boot(page);
  const before = await read(page);
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  await expect(second.locator("p")).toContainText("Другая вкладка");
  expect(await read(second)).toBe(before);
  await second.close();
  await expect(page.locator(".brand-title")).toBeVisible();
});
test("legacy write is possible and triggers safe refusal, not an exclusivity guarantee", async ({
  page,
  context,
}) => {
  await boot(page);
  const legacy = await context.newPage();
  await legacy.goto("/manifest.webmanifest");
  await legacy.evaluate((k) => localStorage.setItem(k, "legacy-wrote"), key);
  await expect(page.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  expect(await read(page)).toBe("legacy-wrote");
});
for (const failure of ["localStorage", "indexedDB", "quota"])
  test(`storage failure ${failure} keeps prior revision`, async ({ page }) => {
    await boot(page);
    const before = await read(page);
    page.on("dialog", (d) => d.accept());
    await page.evaluate((f) => {
      if (f === "localStorage" || f === "quota") {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === "areaplan-lite-v1")
            throw new DOMException(
              "synthetic failure",
              f === "quota" ? "QuotaExceededError" : "SecurityError",
            );
          return original.call(this, k, v);
        };
      } else {
        const original = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (names, mode) {
          if (mode === "readwrite")
            throw new DOMException("synthetic failure", "UnknownError");
          return original.call(this, names, mode);
        };
      }
    }, failure);
    expect(await attempt(page, backup())).toBeTruthy();
    expect(await read(page)).toBe(before);
    await page.reload();
    await expect(page.locator(".brand-title")).toBeVisible();
    expect(await read(page)).toBe(before);
  });
const boundaries = [
  "IMPORT_BEFORE_JOURNAL",
  "IMPORT_MEDIA_COMMITTED",
  "IMPORT_METADATA_COMMITTED",
  "IMPORT_CONFIRMED",
];
for (const boundary of boundaries)
  test(`crash at ${boundary}: metadata and media recover together`, async ({
    page,
    context,
  }) => {
    await boot(page);
    page.on("dialog", (d) => d.accept());
    const old = await page.evaluate(async (k) => {
      const state = JSON.parse(localStorage.getItem(k));
      const png = (color) => {
        const c = document.createElement("canvas");
        c.width = c.height = 2;
        const x = c.getContext("2d");
        x.fillStyle = color;
        x.fillRect(0, 0, 2, 2);
        return c.toDataURL();
      };
      return { state, old: png("red"), next: png("blue") };
    }, key);
    // Seed through the same validated importer to avoid unversioned test mutations.
    old.state.projects[0].planImage = {
      name: "old",
      width: 2,
      height: 2,
      data: old.old,
    };
    expect(await attempt(page, old.state)).toBeNull();
    const before = await read(page);
    const next = JSON.parse(before);
    next.projects[0].planImage = {
      name: "new",
      width: 2,
      height: 2,
      data: old.next,
    };
    await page.evaluate((boundary) => {
      window.__hpTestHooks = {
        point: async (name) => {
          if (name === boundary) {
            window.__paused = true;
            await new Promise(() => {});
          }
        },
      };
    }, boundary);
    await page.evaluate((data) => {
      window.__hpStorage
        .importBackupV12(new File([JSON.stringify(data)], "test.json"))
        .catch(() => {});
    }, next);
    await page.waitForFunction(() => window.__paused);
    await page.close();
    const reopened = await context.newPage();
    await boot(reopened);
    const observed = await reopened.evaluate(async (k) => {
      const state = JSON.parse(localStorage.getItem(k));
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("areaplan-lite-v1", 2);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const blob = await new Promise((resolve, reject) => {
        const r = db
          .transaction("plans")
          .objectStore("plans")
          .get(state.projects[0].id);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const bytes = [...new Uint8Array(await blob.arrayBuffer())];
      db.close();
      return { name: state.projects[0].planImage.name, bytes };
    }, key);
    const committed = boundary === "IMPORT_CONFIRMED";
    expect(observed.name).toBe(committed ? "new" : "old");
    const expected = Buffer.from(
      (committed ? old.next : old.old).split(",")[1],
      "base64",
    );
    expect(
      createHash("sha256").update(Buffer.from(observed.bytes)).digest("hex"),
    ).toBe(createHash("sha256").update(expected).digest("hex"));
  });
test("revision changes during preparation are rejected without overwriting the newer value", async ({
  page,
}) => {
  await boot(page);
  page.on("dialog", (d) => d.accept());
  const result = await page.evaluate(async (data) => {
    const file = new File(["{}"], "test.json");
    file.text = async () => {
      localStorage.setItem("areaplan-lite-v1", "newer-revision");
      return JSON.stringify(data);
    };
    try {
      await window.__hpStorage.importBackupV12(file);
      return null;
    } catch (e) {
      return e.message;
    }
  }, backup());
  expect(result).toContain("Конфликт ревизий");
  expect(await read(page)).toBe("newer-revision");
});
test("repeated interrupted recovery restores present and absent keys and works offline", async ({
  page,
  context,
}) => {
  await boot(page);
  const previous = await read(page);
  await page.evaluate(async (previous) => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("areaplan-lite-v1", 2);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["plans", "recovery"], "readwrite");
      tx.objectStore("plans").put(new Blob(["new"]), "absent-before");
      tx.objectStore("recovery").put(
        { protocol: 1, previous, old: [["absent-before", undefined]] },
        "import",
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem("areaplan-lite-v1", "partial-metadata");
  }, previous);
  await page.close();
  for (let i = 0; i < 2; i++) {
    const interrupted = await context.newPage();
    await interrupted.addInitScript(() => {
      window.__hpTestHooks = {
        point: async (name) => {
          if (name === "RECOVERY_METADATA_RESTORED") {
            window.__paused = true;
            await new Promise(() => {});
          }
        },
      };
    });
    await interrupted.goto("/__hp020__/");
    await interrupted.waitForFunction(() => window.__paused);
    expect(await read(interrupted)).toBe(previous);
    await interrupted.close();
  }
  const recovered = await context.newPage();
  await boot(recovered);
  expect(await read(recovered)).toBe(previous);
  const records = await recovered.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("areaplan-lite-v1", 2);
      r.onsuccess = () => resolve(r.result);
    });
    const get = (store, key) =>
      new Promise((resolve) => {
        db.transaction(store).objectStore(store).get(key).onsuccess = (e) =>
          resolve(e.target.result);
      });
    const values = await Promise.all([
      get("plans", "absent-before"),
      get("recovery", "import"),
    ]);
    db.close();
    return values;
  });
  expect(records).toEqual([undefined, undefined]);
  await recovered.waitForFunction(() => !!navigator.serviceWorker.controller);
  await recovered.evaluate(async (previous) => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("areaplan-lite-v1", 2);
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("recovery", "readwrite");
      tx.objectStore("recovery").put(
        { protocol: 1, previous, old: [] },
        "import",
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem("areaplan-lite-v1", "interrupted-offline");
  }, previous);
  await context.setOffline(true);
  await recovered.reload();
  await expect(recovered.locator(".brand-title")).toBeVisible();
  expect(await read(recovered)).toBe(previous);
});
test("blocked upgrade does not change legacy metadata; closing old connection permits transition", async ({
  context,
}) => {
  const legacy = await context.newPage();
  await legacy.goto("/manifest.webmanifest");
  await legacy.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("areaplan-lite-v1", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("plans");
        r.onsuccess = () => {
          window.legacyDb = r.result;
          resolve();
        };
        r.onerror = () => reject(r.error);
      }),
  );
  const modern = await context.newPage();
  await modern.goto("/");
  await modern.locator("#confirmStorageTransition").click();
  await expect(modern.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  await expect(modern.locator("p")).toContainText("заблокировано");
  expect(await read(modern)).toBeNull();
  await legacy.close();
  await modern.reload();
  await modern.locator("#confirmStorageTransition").click();
  await expect(modern.locator(".brand-title")).toBeVisible();
});
test("versionchange closes current connection and blocks ordinary writes", async ({
  page,
  context,
}) => {
  await boot(page);
  const before = await read(page);
  const upgrader = await context.newPage();
  await upgrader.goto("/manifest.webmanifest");
  await upgrader.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("areaplan-lite-v1", 3);
        r.onsuccess = () => {
          r.result.close();
          resolve();
        };
        r.onerror = () => reject(r.error);
      }),
  );
  await expect(page.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  expect(await read(page)).toBe(before);
});
test("damaged existing metadata is preserved in safe mode without demo replacement", async ({
  page,
}) => {
  await page.goto("/manifest.webmanifest");
  await page.evaluate((k) => {
    localStorage.setItem(k, '{"version":1.3,"projects":[null]}');
    localStorage.setItem("homeplan-storage-transition-v1", "confirmed");
  }, key);
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  expect(await read(page)).toBe('{"version":1.3,"projects":[null]}');
  await expect(
    page.getByRole("button", { name: "Извлечь данные без изменений" }),
  ).toBeVisible();
});
test("legacy client can write during paused import: ADR limitation is observable", async ({
  page,
  context,
}) => {
  await boot(page);
  page.on("dialog", (d) => d.accept());
  const previous = await read(page);
  await page.evaluate(() => {
    window.__hpTestHooks = {
      point: async (name) => {
        if (name === "IMPORT_MEDIA_COMMITTED") {
          window.__paused = true;
          await new Promise(() => {});
        }
      },
    };
  });
  await page.evaluate((data) => {
    window.__hpStorage
      .importBackupV12(new File([JSON.stringify(data)], "test.json"))
      .catch(() => {});
  }, backup());
  await page.waitForFunction(() => window.__paused);
  const legacy = await context.newPage();
  await legacy.goto("/manifest.webmanifest");
  await legacy.evaluate(
    (k) => localStorage.setItem(k, "legacy-during-import"),
    key,
  );
  expect(await read(legacy)).toBe("legacy-during-import");
  await legacy.close();
  await page.close();
  const recovery = await context.newPage();
  await boot(recovery);
  expect(await read(recovery)).toBe(previous);
});
test("recovery restores a previously absent metadata key before normal startup", async ({
  page,
  context,
}) => {
  await boot(page);
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("areaplan-lite-v1", 2);
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("recovery", "readwrite");
      tx.objectStore("recovery").put(
        { protocol: 1, previous: null, old: [] },
        "import",
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.close();
  const reopened = await context.newPage();
  await reopened.addInitScript(() => {
    window.__hpTestHooks = {
      point: async (name) => {
        if (name === "RECOVERY_COMPLETE")
          window.__metadataWasAbsent =
            localStorage.getItem("areaplan-lite-v1") === null;
      },
    };
  });
  await boot(reopened);
  expect(await reopened.evaluate(() => window.__metadataWasAbsent)).toBe(true);
});
test("unsupported Web Locks enters safe mode before any metadata write", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "locks", { value: undefined }),
  );
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  await expect(page.locator("p")).toContainText("Web Locks");
  expect(await read(page)).toBeNull();
});
test("corrupt journal remains intact and diagnostic export is read-only", async ({
  page,
}) => {
  await boot(page);
  const previous = await read(page);
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("areaplan-lite-v1", 2);
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("recovery", "readwrite");
      tx.objectStore("recovery").put({ protocol: 999, old: [] }, "import");
      tx.oncomplete = resolve;
    });
    db.close();
  });
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Безопасный режим HomePlan OS");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Извлечь данные без изменений" }).click(),
  ]);
  const { readFile } = await import("node:fs/promises");
  const diagnostic = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(diagnostic.raw).toBe(previous);
  expect(diagnostic.stores.recovery[0][1].protocol).toBe(999);
  expect(await read(page)).toBe(previous);
});
