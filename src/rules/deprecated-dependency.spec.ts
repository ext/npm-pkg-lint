import { type DocumentNode, parse } from "@humanwhocodes/momoa";
import { beforeEach, expect, it, vi } from "vitest";
import { type VerifyPackageJsonOptions } from "../package-json";
import { type PackageJson } from "../types";
import * as npmInfoModule from "../utils/npm-info";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- exists in mock only
// @ts-expect-error
import { npmInfoMockAdd, npmInfoMockClear } from "../utils/npm-info";
import { deprecatedDependency } from "./deprecated-dependency";

vi.mock(import("../utils/npm-info"));

const options: VerifyPackageJsonOptions = {
	allowedDependencies: new Set(),
	allowedFiles: [],
	ignoreNodeVersion: false,
};

function generateAst(pkg: PackageJson): DocumentNode {
	return parse(JSON.stringify(pkg, null, 2));
}

beforeEach(() => {
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockClear();
});

it("should return error if dependency is deprecated", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { foo: "1.0.0" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo@1.0.0", {
		name: "foo",
		version: "1.0.0",
		deprecated: "no longer maintained",
	});
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			message: '"foo@1.0.0" is deprecated and must not be used',
		}),
	]);
});

it("should check the lowest published stable version of a wildcard peer dependency", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		peerDependencies: { foo: "*" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo", {
		name: "foo",
		version: "2.0.0",
		versions: ["2.0.0", "0.1.0-beta.1", "1.2.0", "1.0.1"],
	});
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo@1.0.1", {
		name: "foo",
		version: "1.0.1",
		deprecated: "use 2.0.0",
	});
	expect(await deprecatedDependency(pkg, generateAst(pkg), options)).toEqual([
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			message: '"foo@1.0.1" is deprecated and must not be used',
		}),
	]);
});

it("should accept a wildcard alias without a 0.0.0 release", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { alias: "npm:@scope/foo@*" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("@scope/foo", {
		name: "@scope/foo",
		version: "1.0.0",
		versions: ["1.0.0"],
	});
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("@scope/foo@1.0.0", { name: "@scope/foo", version: "1.0.0" });
	expect(await deprecatedDependency(pkg, generateAst(pkg), options)).toEqual([]);
});

it("should skip npm: alias without a version specifier", async () => {
	expect.assertions(2);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { spam: "npm:foo" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	npmInfo.mockClear();
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([]);
	expect(npmInfo).not.toHaveBeenCalled();
});

it("should not return error if dependency is not deprecated", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { foo: "1.0.0" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo@1.0.0", { name: "foo", version: "1.0.0" });
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([]);
});

it("should ignore packages with file: prefix", async () => {
	expect.assertions(2);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { foo: "file:../foo" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	npmInfo.mockClear();
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([]);
	expect(npmInfo).not.toHaveBeenCalled();
});

it("should ignore @types/node", async () => {
	expect.assertions(2);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { "@types/node": "*" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	npmInfo.mockClear();
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([]);
	expect(npmInfo).not.toHaveBeenCalled();
});

it("should not return error if dependency is explicitly allowed", async () => {
	expect.assertions(2);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { foo: "1.0.0" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	npmInfo.mockClear();
	const ast = generateAst(pkg);
	const allowedOptions: VerifyPackageJsonOptions = {
		allowedDependencies: new Set(["foo"]),
		allowedFiles: [],
		ignoreNodeVersion: false,
	};
	expect(await deprecatedDependency(pkg, ast, allowedOptions)).toEqual([]);
	expect(npmInfo).not.toHaveBeenCalled();
});

it("should return error if aliased dependency is deprecated", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { aliased: "npm:foo@1.0.0" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo@1.0.0", {
		name: "foo",
		version: "1.0.0",
		deprecated: "no longer maintained",
	});
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			message: '"foo@1.0.0" is deprecated and must not be used',
		}),
	]);
});

it("should check devDependencies and peerDependencies for deprecated packages", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		devDependencies: { foo: "1.0.0" },
		peerDependencies: { bar: "1.0.0" },
	};
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("foo@1.0.0", {
		name: "foo",
		version: "1.0.0",
		deprecated: "no longer maintained",
	});
	/* eslint-disable-next-line @typescript-eslint/no-unsafe-call -- technical debt */
	npmInfoMockAdd("bar@1.0.0", {
		name: "bar",
		version: "1.0.0",
		deprecated: "no longer maintained",
	});
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			message: '"foo@1.0.0" is deprecated and must not be used',
		}),
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			message: '"bar@1.0.0" is deprecated and must not be used',
		}),
	]);
});

it("should return warning if a dependency is not published to the registry", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		dependencies: { foo: "1.0.0" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	const error = Object.assign(new Error("not found"), {
		code: "E404",
		summary: "Not found",
		detail: "package not found",
	});
	npmInfo.mockRejectedValueOnce(error);
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([
		expect.objectContaining({
			ruleId: "no-deprecated-dependency",
			severity: 1,
			message: '"foo@1.0.0" is not published to the NPM registry',
		}),
	]);
});

it("should not return warning if a devDependency is not published to the registry", async () => {
	expect.assertions(1);
	const pkg: PackageJson = {
		name: "my-app",
		version: "1.0.0",
		devDependencies: { foo: "1.0.0" },
	};
	const npmInfo = vi.spyOn(npmInfoModule, "npmInfo");
	const error = Object.assign(new Error("not found"), {
		code: "E404",
		summary: "Not found",
		detail: "package not found",
	});
	npmInfo.mockRejectedValueOnce(error);
	const ast = generateAst(pkg);
	expect(await deprecatedDependency(pkg, ast, options)).toEqual([]);
});
