import * as tar from "tar";
import { type ReadEntry } from "tar";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTarball } from "./tarball";
import { type PackageJson } from "./types";

vi.mock(import("tar"));

vi.mocked(tar.list).mockImplementation((options) => {
	const { onEntry } = options;
	if (!onEntry) {
		return Promise.resolve();
	}
	for (const filename of mockFilelist) {
		/* eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- technical debt */
		void onEntry({
			path: filename,
		} as ReadEntry);
	}
	return Promise.resolve();
});

let mockFilelist = [] as string[];

function setMockFiles(filelist: string[]): void {
	mockFilelist = filelist.map((it) => `pkg-root/${it}`);
}

beforeEach(() => {
	setMockFiles([]);
});

it("should return error if disallowed file is found", async () => {
	expect.assertions(3);
	setMockFiles(["foo.spec.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz" },
		{ allowedFiles: [] },
	);
	expect(results).toHaveLength(1);
	expect(results[0].filePath).toBe("mock-pkg-1.2.3.tgz");
	expect(results[0].messages).toMatchInlineSnapshot(`
		[
		  {
		    "column": 1,
		    "line": 1,
		    "message": "foo.spec.js is not allowed in tarball",
		    "ruleId": "no-disallowed-files",
		    "severity": 2,
		  },
		]
	`);
});

it("should use reportPath if given", async () => {
	expect.assertions(2);
	setMockFiles(["foo.spec.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz", reportPath: "other-path" },
		{ allowedFiles: [] },
	);
	expect(results).toHaveLength(1);
	expect(results[0].filePath).toBe("other-path");
});

it("should not report disallowed file if it matches --allow-file exactly", async () => {
	expect.assertions(1);
	setMockFiles(["foo.spec.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz" },
		{ allowedFiles: ["foo.spec.js"] },
	);
	expect(results).toEqual([]);
});

it("should not report disallowed file if it matches --allow-file glob", async () => {
	expect.assertions(1);
	setMockFiles(["foo.spec.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz" },
		{ allowedFiles: ["*.spec.js"] },
	);
	expect(results).toEqual([]);
});

it("should not report any disallowed files if --allow-file is set to '**/*,**/.*'", async () => {
	expect.assertions(1);
	setMockFiles(["foo.spec.js", ".eslintrc.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz" },
		{ allowedFiles: ["**/*", "**/.*"] },
	);
	expect(results).toEqual([]);
});

it("should still report disallowed file if --allow-file does not match", async () => {
	expect.assertions(1);
	setMockFiles(["foo.spec.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
	};
	const results = await verifyTarball(
		pkg,
		{ filePath: "mock-pkg-1.2.3.tgz" },
		{ allowedFiles: ["bar.spec.js"] },
	);
	expect(results).toHaveLength(1);
});

describe("should return error if package.json references missing file", () => {
	it.each`
		field                    | template
		${"main"}                | ${{ main: "index.js" }}
		${"browser"}             | ${{ browser: "index.js" }}
		${"module"}              | ${{ module: "index.js" }}
		${"jsnext:main"}         | ${{ "jsnext:main": "index.js" }}
		${"types"}               | ${{ types: "index.d.ts" }}
		${"typings"}             | ${{ typings: "index.d.ts" }}
		${"bin (single)"}        | ${{ bin: "index.js" }}
		${"bin (multiple)"}      | ${{ bin: { foo: "dist/foo.js", bar: "dist/bar.js" } }}
		${"man (single)"}        | ${{ man: "man/foo.1" }}
		${"man (multiple)"}      | ${{ man: ["man/foo.1", "man/bar.1"] }}
		${"exports (sugar)"}     | ${{ exports: "./index.js" }}
		${"exports (subpath)"}   | ${{ exports: { ".": "./index.js", "./foo": "./dist/foo.js" } }}
		${"exports (condition)"} | ${{ exports: { ".": { require: "./index.cjs", import: "./index.mjs" } } }}
		${"exports (nested)"}    | ${{ exports: { ".": { browser: { require: "./index.cjs" } } } }}
	`("$field", async ({ template }) => {
		expect.assertions(3);
		setMockFiles([]);
		const pkg: PackageJson = {
			name: "mock-pkg",
			version: "1.2.3",
			...(template as object),
		};
		const results = await verifyTarball(
			pkg,
			{ filePath: "mock-pkg-1.2.3.tgz" },
			{ allowedFiles: [] },
		);
		expect(results).toHaveLength(1);
		expect(results[0].filePath).toBe("mock-pkg-1.2.3.tgz");
		expect(results[0].messages).toMatchSnapshot();
	});
});

describe("should not return error if package.json references existing file", () => {
	it.each`
		field                    | template
		${"main"}                | ${{ main: "index.js" }}
		${"browser"}             | ${{ browser: "index.js" }}
		${"module"}              | ${{ module: "index.js" }}
		${"jsnext:main"}         | ${{ "jsnext:main": "index.js" }}
		${"types"}               | ${{ types: "index.d.ts" }}
		${"typings"}             | ${{ typings: "index.d.ts" }}
		${"bin (single)"}        | ${{ bin: "index.js" }}
		${"bin (multiple)"}      | ${{ bin: { foo: "dist/foo.js", bar: "dist/bar.js" } }}
		${"man (single)"}        | ${{ man: "man/foo.1" }}
		${"man (multiple)"}      | ${{ man: ["man/foo.1", "man/bar.1"] }}
		${"exports (sugar)"}     | ${{ exports: "./index.js" }}
		${"exports (subpath)"}   | ${{ exports: { ".": "./index.js", "./foo": "./dist/foo.js" } }}
		${"exports (condition)"} | ${{ exports: { ".": { require: "./index.cjs", import: "./index.mjs" } } }}
		${"sideEffects (true)"}  | ${{ sideEffects: true }}
		${"sideEffects (false)"} | ${{ sideEffects: false }}
		${"sideEffects (empty)"} | ${{ sideEffects: [] }}
		${"sideEffects (files)"} | ${{ sideEffects: ["./index.js", "dist/foo.js", "./dist/*.js"] }}
		${"exports (wildcard)"}  | ${{ exports: { "./foo/*": "./foo/*.js" } }}
		${"exports (null)"}      | ${{ exports: { ".": null, "./foo": { condition: null } } }}
		${"exports (nested)"}    | ${{ exports: { ".": { browser: { require: "./index.cjs" } } } }}
	`("$field", async ({ template }) => {
		expect.assertions(1);
		setMockFiles([
			"index.js",
			"index.cjs",
			"index.mjs",
			"index.d.ts",
			"dist/foo.js",
			"dist/bar.js",
			"man/foo.1",
			"man/bar.1",
		]);
		const pkg: PackageJson = {
			name: "mock-pkg",
			version: "1.2.3",
			...(template as object),
		};
		const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
		expect(results).toEqual([]);
	});
});

it("should report each missing sideEffects file or pattern", async () => {
	expect.assertions(1);
	setMockFiles(["dist/present.js", "dist/styles/theme.css"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		sideEffects: ["./dist/present.js", "./dist/missing.js", "*.css", "./plugins/*.js"],
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results[0]?.messages).toEqual([
		expect.objectContaining({
			ruleId: "no-missing-side-effects",
			message: "./dist/missing.js (pkg.sideEffects) is not present in tarball",
		}),
		expect.objectContaining({
			ruleId: "no-missing-side-effects",
			message: "./plugins/*.js (pkg.sideEffects) is not present in tarball",
		}),
	]);
});

it("should keep checking files when sideEffects contains non-string entries", async () => {
	expect.assertions(1);
	setMockFiles(["dist/present.js"]);
	const pkg = {
		name: "mock-pkg",
		version: "1.2.3",
		sideEffects: ["./dist/present.js", null, 1, false, {}, "./dist/missing.js"],
		man: "manual.1",
	} as PackageJson;
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results[0]?.messages).toEqual([
		expect.objectContaining({
			ruleId: "no-missing-side-effects",
			message: "./dist/missing.js (pkg.sideEffects) is not present in tarball",
		}),
		expect.objectContaining({ ruleId: "no-missing-man" }),
	]);
});

it("should handle directories with index.js", async () => {
	expect.assertions(1);
	setMockFiles(["dist/index.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		main: "dist",
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results).toEqual([]);
});

it("should handle directories with index.js and trailing slash", async () => {
	expect.assertions(1);
	setMockFiles(["dist/index.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		main: "dist/",
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results).toEqual([]);
});

it("should handle filenames without .js", async () => {
	expect.assertions(1);
	setMockFiles(["index.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		main: "index",
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results).toEqual([]);
});

it("should handle leading ./", async () => {
	expect.assertions(1);
	setMockFiles(["index.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		main: "./index.js",
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results).toEqual([]);
});

it("should handle browser field containing false", async () => {
	expect.assertions(1);
	setMockFiles(["index.js"]);
	const pkg: PackageJson = {
		name: "mock-pkg",
		version: "1.2.3",
		browser: {
			foo: false,
		},
	};
	const results = await verifyTarball(pkg, { filePath: "mock-path" }, { allowedFiles: [] });
	expect(results).toEqual([]);
});
