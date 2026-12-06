// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @dev Cheatcodes used here (no forge-std needed).
interface Vm {
    function readFile(string calldata path) external view returns (string memory);
    function parseJsonBytes(string calldata json, string calldata key) external pure returns (bytes memory);
    function parseJsonBytes32(string calldata json, string calldata key) external pure returns (bytes32);
    function parseJsonAddress(string calldata json, string calldata key) external pure returns (address);
    function parseJsonUint(string calldata json, string calldata key) external pure returns (uint256);
    function envOr(string calldata name, string calldata defaultValue) external view returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function deal(address who, uint256 amount) external;
    function prank(address sender) external;
    function txGasPrice(uint256 price) external;
    function warp(uint256 timestamp) external;
    function toString(uint256 value) external pure returns (string memory);
}

interface IFactory {
    function predict(bytes32 firstRoot, bytes32 salt) external view returns (address);
    function implementation() external view returns (address);
    function isVault(address) external view returns (bool);
}

interface IVault {
    function root() external view returns (bytes32);
    function epoch() external view returns (uint32);
    function nextLeaf() external view returns (uint32);
    function nextReserved() external view returns (uint32);
    function guardianRoot() external view returns (bytes32);
    function guardianEpoch() external view returns (uint32);
    function pendingRoot() external view returns (bytes32);
    function executeRecovery() external;
}

/// @notice Replays the kit's signed vault transactions (test/vectors/kit/vault.json) against the DEPLOYED
///         LeafVaultFactory and LeafVault on a fork. Skipped unless QK_FORK_URL is set:
///           QK_FORK_URL=https://bsc-rpc.publicnode.com forge test --match-contract ForkLeafVault -vv
///           QK_FORK_URL=https://mainnet.base.org        forge test --match-contract ForkLeafVault -vv
contract ForkLeafVaultTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant RELAYER = address(0xBEEF00000000000000000000000000000000BEEf);

    function test_kitTransactionsOnDeployedContracts() public {
        string memory url = vm.envOr("QK_FORK_URL", string(""));
        if (bytes(url).length == 0) return; // no fork configured: nothing to check
        vm.createSelectFork(url);

        string memory j = vm.readFile("../../test/vectors/kit/vault.json");
        IFactory factory = IFactory(vm.parseJsonAddress(j, ".factory"));
        address vaultAddr = vm.parseJsonAddress(j, ".vault");
        IVault vault = IVault(vaultAddr);
        address to = vm.parseJsonAddress(j, ".to");

        require(address(factory).code.length > 0, "factory not deployed on this chain");
        require(factory.implementation() == vm.parseJsonAddress(j, ".implementation"), "implementation");
        require(factory.predict(vm.parseJsonBytes32(j, ".firstRoot"), vm.parseJsonBytes32(j, ".salt")) == vaultAddr, "kit address != factory.predict");
        require(vaultAddr.code.length == 0, "test vault already deployed on this chain");

        string memory c = _chain(j);
        vm.deal(vaultAddr, 1 ether);
        uint256 toBefore = to.balance;

        // 1. First spend: the factory deploys the vault and runs the kit-signed batch (leaf from the vectors).
        _send(address(factory), vm.parseJsonBytes(j, string.concat(c, ".deployAndExecute")));
        require(factory.isVault(vaultAddr), "not deployed");
        require(to.balance == toBefore + 0.01 ether, "first batch did not pay");

        // 2. A two-call batch with a relay fee: the relayer is repaid, capped at the signed 0.001.
        uint256 relayerBefore = RELAYER.balance;
        vm.txGasPrice(1 gwei);
        _send(vaultAddr, vm.parseJsonBytes(j, string.concat(c, ".execute")));
        require(to.balance == toBefore + 0.06 ether, "second batch did not pay");
        uint256 fee = RELAYER.balance - relayerBefore;
        require(fee > 0 && fee <= 0.001 ether, "relay fee");
        // The same signed batch can never run twice.
        vm.prank(RELAYER);
        (bool again,) = vaultAddr.call(vm.parseJsonBytes(j, string.concat(c, ".execute")));
        require(!again, "replay accepted");

        // 3. A reserved leaf sets the kit's guardian tree.
        _send(vaultAddr, vm.parseJsonBytes(j, string.concat(c, ".setGuardian")));
        require(vault.guardianRoot() == vm.parseJsonBytes32(j, ".guardianRoot"), "guardian root");
        require(vault.guardianEpoch() == 1, "guardian epoch");

        // 4. The guardian proposes a new root; after 7 days anyone installs it.
        _send(vaultAddr, vm.parseJsonBytes(j, string.concat(c, ".proposeRecovery")));
        bytes32 newRoot = vm.parseJsonBytes32(j, ".newRoot");
        require(vault.pendingRoot() == newRoot, "pending root");
        vm.warp(block.timestamp + 7 days + 1);
        vault.executeRecovery();
        require(vault.root() == newRoot && vault.epoch() == 1, "recovery");
    }

    function _chain(string memory j) private view returns (string memory) {
        for (uint256 i; i < 2; ++i) {
            string memory p = string.concat(".chains[", vm.toString(i), "]");
            if (vm.parseJsonUint(j, string.concat(p, ".chainId")) == block.chainid) return p;
        }
        revert("no vectors for this chain");
    }

    function _send(address target, bytes memory data) private {
        vm.prank(RELAYER);
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}
