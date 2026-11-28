import { escapeString } from "@clusterio/lib";
import { GetInstancesRequest, UpdateInstancesEvent } from "./index.js";


class InstancePlugin {
	constructor(instance, logger, pluginName) {
		this.instance = instance;
		this.logger = logger;
		this.pluginName = pluginName;
	}

	async init() {
		if (!this.instance.config.get("factorio.enable_save_patching")) {
			throw new Error("server_select plugin requires save patching.");
		}

		this.pendingCommands = [];
		this.currentlySending = false;
		this.instance.handle(UpdateInstancesEvent, this.handleUpdateInstancesEvent.bind(this));
	}

	async sendPendingRcon() {
		this.currentlySending = true;
		while (this.pendingCommands.length) {
			let task = this.pendingCommands.shift();
			try {
				let result = await this.instance.sendRcon(task.command, task.expectEmpty, this.pluginName);
				task.resolve(result);
			} catch (err) {
				task.reject(err);
			}
		}
		this.currentlySending = false;
	}

	async serialRcon(command, expectEmpty = false) {
		let promise = new Promise((resolve, reject) => {
			this.pendingCommands.push({resolve, reject, command, expectEmpty});
		});
		if (!this.currentlySending) {
			this.sendPendingRcon();
		}
		return await promise;
	}

	async updateList() {
		let instances = await this.instance.sendTo("controller", new GetInstancesRequest());
		let instancesJson = escapeString(JSON.stringify(instances));
		await this.serialRcon(`/sc server_select.update_instances("${instancesJson}", true)`, true);
	}

	onControllerConnectionEvent(event) {
		if (event === "connect" && this.instance.status === "running") {
			this.updateList().catch(err => this.logger.error(`Unexpected error updating server list:\n${err.stack}`));
		}
	}

	async onStart() {
		await this.updateList();
	}

	async handleUpdateInstancesEvent(event) {
		if (this.instance.status !== "running") {
			return;
		}
		let instancesJson = escapeString(JSON.stringify(event.instances));
		await this.serialRcon(`/sc server_select.update_instances("${instancesJson}", ${event.full})`, true);
	}
}

export default async function({ instance, logger, plugin }) {
	const serverSelect = new InstancePlugin(instance, logger, plugin.name);
	await serverSelect.init();
	instance.hooks.controllerConnectionEvent.attach(plugin.name, serverSelect.onControllerConnectionEvent.bind(serverSelect));
	instance.hooks.start.attach(plugin.name, serverSelect.onStart.bind(serverSelect));
}
