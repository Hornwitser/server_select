import { GetInstancesRequest, UpdateInstancesEvent } from "./index.js";

class ControllerPlugin {
	constructor(controller) {
		this.controller = controller;
	}

	async init() {
		this.instances = new Map();
		if (this.controller.config.get("server_select.show_unknown_instances")) {
			for (let instance of this.controller.instances.values()) {
				let instanceId = instance.id;
				if (instance.status === "unknown") {
					this.instances.set(instanceId, {
						"id": instanceId,
						"name": instance.config.get("instance.name"),
						"status": "unknown",
					});
				}
			}
		}
		this.controller.handle(GetInstancesRequest, () => [...this.instances.values()]);
	}

	async onControllerConfigFieldChanged(field, curr, prev) {
		if (
			field === "server_select.show_unknown_instances"
			|| field === "server_select.show_offline_instances"
		) {
			this.updateInstances();
		}
	}

	shouldShowInstance(instance) {
		if (["unassigned", "deleted"].includes(instance.status)) {
			return false;
		}
		if (instance.status === "unknown") {
			return this.controller.config.get("server_select.show_unknown_instances");
		}
		if (instance.status === "running") {
			return true;
		}
		return this.controller.config.get("server_select.show_offline_instances");
	}

	updateInstanceData(instance) {
		let instanceId = instance.config.get("instance.id");
		if (instance.status === "running") {
			let hostConnection = this.controller.wsServer.hostConnections.get(
				instance.config.get("instance.assigned_host")
			);
			if (!hostConnection) { // Should be impossible
				return undefined;
			}

			let currentData = {
				id: instance.id,
				name: instance.config.get("instance.name"),
				status: instance.status,
				game_port: instance.gamePort,
				public_address: this.controller.hosts.get(instance.config.get("instance.assigned_host"))?.publicAddress,
				game_version: instance.factorioVersion,
			};
			this.instances.set(instanceId, currentData);
		}

		let instanceData = this.instances.get(instanceId);
		if (!instanceData) {
			instanceData = {
				"id": instanceId,
				"name": instance.config.get("instance.name"),
			};
			this.instances.set(instanceId, instanceData);
		}
		instanceData["status"] = instance.status;
		return instanceData;
	}

	sendInstanceUpdate(instance) {
			let instanceData = this.updateInstanceData(instance);
			if (instanceData) {
				this.controller.sendTo("allInstances",
					new UpdateInstancesEvent([instanceData], false),
				);
			}
	}

	async onInstanceStatusChanged(instance, prev) {
		let instanceId = instance.config.get("instance.id");
		if (this.shouldShowInstance(instance)) {
			this.sendInstanceUpdate(instance);

		} else {
			this.instances.delete(instanceId);
			this.controller.sendTo("allInstances",
				new UpdateInstancesEvent(
					[{ id: instance.config.get("instance.id"), removed: true }],
					false,
				),
			);
		}
	}

	async onInstanceConfigFieldChanged(instance, field, currentValue, previousValue) {
		if (field === "instance.name") {
			if (this.shouldShowInstance(instance)) {
				this.sendInstanceUpdate(instance);
			}
		}
	}

	updateInstances() {
		for (let instance of this.controller.instances.values()) {
			let instanceId = instance.id;
			if (this.shouldShowInstance(instance)) {
				if (!this.instances.has(instanceId)) {
					this.updateInstanceData(instance);
				}
			} else {
				this.instances.delete(instanceId);
			}
		}

		this.controller.sendTo("allInstances",
			new UpdateInstancesEvent([...this.instances.values()], true)
		);
	}
}

export default async function({ controller, plugin }) {
	const serverSelect = new ControllerPlugin(controller);
	await serverSelect.init();
	controller.hooks.controllerConfigFieldChanged.attach(plugin.name, serverSelect.onControllerConfigFieldChanged.bind(serverSelect));
	controller.hooks.instanceStatusChanged.attach(plugin.name, serverSelect.onInstanceStatusChanged.bind(serverSelect));
	controller.hooks.instanceConfigFieldChanged.attach(plugin.name, serverSelect.onInstanceConfigFieldChanged.bind(serverSelect));
}
