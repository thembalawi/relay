import page from "./index.html";

const server = Bun.serve({
	hostname: "localhost",
	port: Number(process.env.PORT ?? 4310),
	development: false,
	routes: { "/": page },
});

console.log(`Open http://localhost:${server.port}`);
