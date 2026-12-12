export type TemplateKind = "empty" | "python" | "node";

const ENV_EXAMPLE = "# Copy this file to .env and fill in your values.\n# Never commit .env.\n";

const GITIGNORE_COMMON = `# Secrets
.env
.env.*
!.env.example

# Editor and system files
.DS_Store
Thumbs.db
.idea/
`;

const GITIGNORE_PYTHON = `# Python
__pycache__/
*.py[cod]
.venv/
venv/
.pytest_cache/
.ipynb_checkpoints/

${GITIGNORE_COMMON}`;

const GITIGNORE_NODE = `# Node
node_modules/
dist/
build/
*.log

${GITIGNORE_COMMON}`;

const readme = (name: string, steps: string): string => `# ${name}

## Get started

${steps}
`;

/** Files for a new project. Paths use forward slashes. */
export function templateFiles(kind: TemplateKind, name: string): Record<string, string> {
  if (kind === "python") {
    return {
      "README.md": readme(name, "```bash\npython -m venv .venv\nsource .venv/bin/activate   # Windows: .venv\\Scripts\\activate\npip install -r requirements.txt\n```"),
      ".gitignore": GITIGNORE_PYTHON,
      ".env.example": ENV_EXAMPLE,
      "requirements.txt": "# Add your packages here\n",
      "src/__init__.py": "",
    };
  }
  if (kind === "node") {
    return {
      "README.md": readme(name, "```bash\nnpm install\nnpm start\n```"),
      ".gitignore": GITIGNORE_NODE,
      ".env.example": ENV_EXAMPLE,
      "package.json": JSON.stringify({ name: name.toLowerCase().replace(/[^a-z0-9-_.]+/g, "-"), version: "0.1.0", private: true, scripts: { start: "node src/index.js" } }, null, 2) + "\n",
      "src/index.js": "console.log('Hello from " + name.replace(/['\\]/g, "") + "');\n",
    };
  }
  return {};
}

/** A starter .gitignore for a kind of project (the label comes from detectKind). */
export function gitignoreFor(kindLabel: string | undefined): string {
  if (kindLabel?.startsWith("Python")) return GITIGNORE_PYTHON;
  if (kindLabel?.startsWith("Node")) return GITIGNORE_NODE;
  return GITIGNORE_COMMON;
}
