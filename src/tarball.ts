import fs from "node:fs/promises";
import { matchesGlob } from "node:path";
import { type ReadEntry, entries, list } from "tar";
import { isBlacklisted } from "./blacklist";
import { type Message } from "./message";
import { type Result } from "./result";
import { type PackageJson, type PackageJsonExports } from "./types";

export interface TarballMeta {
	/** Path to tarball on disk */
	filePath: string;

	/** Path to use in report (default filePath) */
	reportPath?: string | undefined;
}

export interface VerifyTarballOptions {
	/** List of filenames/globs explicitly allowed even if otherwise disallowed */
	allowedFiles: string[];
}

interface RequiredFile {
	field: string;
	ruleId: string;
	filename: string;
}

const ruleId = "no-missing-main";

function normalize(filename: string): string {
	return filename.replace(/^[^/]+\//, "");
}

export async function getFileList(filename: string): Promise<string[]> {
	const entries: ReadEntry[] = [];
	await list({
		file: filename,
		strict: true,
		onEntry(entry: ReadEntry) {
			entries.push(entry);
		},
	});
	return entries.map((entry) => {
		const filename = entry.path;
		return normalize(filename);
	});
}

export async function getFileContent(
	tarball: TarballMeta,
	filenames: string[],
): Promise<Record<string, Buffer>> {
	const contents: Record<string, Buffer> = {};
	const input = await fs.readFile(tarball.filePath);
	const archive = entries(input, {
		file: tarball.filePath,
		filter(path): boolean {
			return filenames.includes(normalize(path));
		},
	});
	for await (const entry of archive) {
		const p = normalize(entry.path);
		contents[p] = Buffer.from(await entry.bytes());
	}
	return contents;
}

function isAllowedFile(filename: string, allowedFiles: readonly string[]): boolean {
	return allowedFiles.some((pattern) => matchesGlob(filename, pattern));
}

export function blacklistedFiles(
	filelist: string[],
	allowedFiles: readonly string[] = [],
): string[] {
	return filelist.filter(
		(filename) => isBlacklisted(filename) && !isAllowedFile(filename, allowedFiles),
	);
}

function normalizeRequiredFiles(
	src: string | string[] | Record<string, string | boolean>,
): string[] {
	if (typeof src === "string") {
		return [src];
	}
	if (Array.isArray(src)) {
		return src;
	}
	return Object.values(src).filter((it) => it !== false) as string[];
}

function* yieldRequiredFiles(
	src: string | string[] | Record<string, string | boolean>,
	template: Pick<RequiredFile, "field" | "ruleId">,
): Generator<RequiredFile> {
	const files = normalizeRequiredFiles(src);
	for (const filename of files) {
		yield { ...template, filename };
	}
}

function* yieldExportedFiles(
	exports: undefined | null | string | PackageJsonExports,
): Generator<RequiredFile> {
	if (!exports) {
		return;
	}

	if (typeof exports === "string") {
		yield {
			field: "exports",
			ruleId: "no-missing-exports",
			filename: exports,
		};
		return;
	}

	for (const [key, value] of Object.entries(exports)) {
		/* ignore wildcards for now */
		if (key.includes("*")) {
			continue;
		}
		yield* yieldExportedFiles(value);
	}
}

function* requiredFiles(pkg: PackageJson): Generator<RequiredFile> {
	yield* yieldExportedFiles(pkg.exports);
	if (pkg.main) {
		yield* yieldRequiredFiles(pkg.main, { field: "main", ruleId });
	}
	if (pkg.browser) {
		yield* yieldRequiredFiles(pkg.browser, { field: "browser", ruleId });
	}
	if (pkg.module) {
		yield* yieldRequiredFiles(pkg.module, { field: "module", ruleId });
	}
	if (pkg["jsnext:main"]) {
		yield* yieldRequiredFiles(pkg["jsnext:main"], {
			field: "jsnext:main",
			ruleId,
		});
	}
	if (pkg.types) {
		yield* yieldRequiredFiles(pkg.types, { field: "types", ruleId: "no-missing-types" });
	}
	if (pkg.typings) {
		yield* yieldRequiredFiles(pkg.typings, { field: "typings", ruleId: "no-missing-typings" });
	}
	if (pkg.bin) {
		yield* yieldRequiredFiles(pkg.bin, { field: "bin", ruleId: "no-missing-binary" });
	}
	if (Array.isArray(pkg.sideEffects)) {
		const files = pkg.sideEffects.filter((entry: unknown) => typeof entry === "string");
		yield* yieldRequiredFiles(files, {
			field: "sideEffects",
			ruleId: "no-missing-side-effects",
		});
	}
	if (pkg.man) {
		yield* yieldRequiredFiles(pkg.man, { field: "man", ruleId: "no-missing-man" });
	}
}

function fileExists(filelist: string[], { filename, field }: RequiredFile): boolean {
	if (field === "sideEffects") {
		/* Patterns without a slash apply to matching names in any directory. */
		const pattern = filename.includes("/") ? filename.replace(/^\.\//, "") : `**/${filename}`;
		return filelist.some((file) => matchesGlob(file, pattern));
	}

	/* strip leading ./ */
	filename = filename.replace(/^\.\//, "");

	/* exact match for filename */
	if (filelist.includes(filename)) {
		return true;
	}

	/* try to append ".js" */
	if (filelist.includes(`${filename}.js`)) {
		return true;
	}

	/* test if it is actually a directory with index.js */
	if (filelist.includes(`${filename.replace(/\/$/, "")}/index.js`)) {
		return true;
	}

	return false;
}

/**
 * @param pkg - Parsed `package.json` data
 * @param tarball - Tarball paths
 * @param options - Additional options, e.g. `allowedFiles`
 */
export async function verifyTarball(
	pkg: PackageJson,
	tarball: TarballMeta,
	options: VerifyTarballOptions,
): Promise<Result[]> {
	const messages: Message[] = [];
	const filelist = await getFileList(tarball.filePath);

	const disallowedFiles = blacklistedFiles(filelist, options.allowedFiles);
	for (const filename of disallowedFiles) {
		messages.push({
			ruleId: "no-disallowed-files",
			severity: 2,
			message: `${filename} is not allowed in tarball`,
			line: 1,
			column: 1,
		});
	}

	for (const requiredFile of requiredFiles(pkg)) {
		if (!fileExists(filelist, requiredFile)) {
			messages.push({
				ruleId: requiredFile.ruleId,
				severity: 2,
				message: `${requiredFile.filename} (pkg.${requiredFile.field}) is not present in tarball`,
				line: 1,
				column: 1,
			});
		}
	}

	if (messages.length === 0) {
		return [];
	}

	return [
		{
			messages,
			filePath: tarball.reportPath ?? tarball.filePath,
			errorCount: messages.filter((it) => it.severity === 2).length,
			warningCount: messages.filter((it) => it.severity === 1).length,
			fixableErrorCount: 0,
			fixableWarningCount: 0,
		},
	];
}
