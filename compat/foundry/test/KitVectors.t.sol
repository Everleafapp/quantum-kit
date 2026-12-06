// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {LeafVerifier} from "../src/LeafVerifier.sol";

/// @dev The few Foundry cheatcodes this test uses (no forge-std needed).
interface Vm {
    function readFile(string calldata path) external view returns (string memory);
    function parseJsonBytes32(string calldata json, string calldata key) external pure returns (bytes32);
    function parseJsonBytes32Array(string calldata json, string calldata key) external pure returns (bytes32[] memory);
    function parseJsonUint(string calldata json, string calldata key) external pure returns (uint256);
    function parseJsonUintArray(string calldata json, string calldata key) external pure returns (uint256[] memory);
    function toString(uint256 value) external pure returns (string memory);
}

/// @dev Exposes the library over real calldata, as LeafVault calls it.
contract Harness {
    function verify(
        bytes32[67] calldata sig,
        bytes32 digest,
        uint256 idx,
        bytes32[12] calldata path,
        bytes32 root,
        bytes32 pubSeed,
        uint256 kind,
        uint256 epoch
    ) external pure returns (bool) {
        return LeafVerifier.verify(sig, digest, idx, path, root, pubSeed, kind, epoch);
    }

    function leafFromSig(bytes32[67] calldata sig, bytes32 digest, bytes32 pubSeed, uint256 kind, uint256 epoch, uint256 leaf)
        external
        pure
        returns (bytes32)
    {
        return LeafVerifier.leafFromSig(sig, digest, pubSeed, kind, epoch, leaf);
    }

    function digits(bytes32 digest) external pure returns (uint256[67] memory) {
        return LeafVerifier.digits(digest);
    }
}

contract KitVectorsTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    Harness private h;

    function setUp() public {
        h = new Harness();
    }

    function _sig(string memory j, string memory key) private pure returns (bytes32[67] memory s) {
        bytes32[] memory a = vm.parseJsonBytes32Array(j, key);
        require(a.length == 67, "sig length");
        for (uint256 i; i < 67; ++i) s[i] = a[i];
    }

    function _path(string memory j, string memory key) private pure returns (bytes32[12] memory p) {
        bytes32[] memory a = vm.parseJsonBytes32Array(j, key);
        require(a.length == 12, "path length");
        for (uint256 i; i < 12; ++i) p[i] = a[i];
    }

    struct Tree {
        bytes32 pubSeed;
        uint256 kind;
        uint256 epoch;
        bytes32 root;
    }

    /// Every kit signature verifies; tampering does not.
    function test_kitSignaturesVerify() public view {
        string memory j = vm.readFile("../../test/vectors/kit/wots.json");
        uint256 checked;
        for (uint256 t; t < 2; ++t) {
            string memory tp = string.concat(".trees[", vm.toString(t), "]");
            Tree memory tr = Tree({
                pubSeed: vm.parseJsonBytes32(j, ".pubSeed"),
                kind: vm.parseJsonUint(j, string.concat(tp, ".kind")),
                epoch: vm.parseJsonUint(j, string.concat(tp, ".epoch")),
                root: vm.parseJsonBytes32(j, string.concat(tp, ".root"))
            });
            // signatures per tree, as scripts/gen-wots-vectors.ts writes them
            uint256 n = t == 0 ? 7 : 3;
            for (uint256 s; s < n; ++s) {
                _check(j, string.concat(tp, ".signatures[", vm.toString(s), "]"), tr, s);
                ++checked;
            }
        }
        require(checked == 10, "expected 10 signatures");
    }

    function _check(string memory j, string memory sp, Tree memory tr, uint256 s) private view {
        bytes32[67] memory sig = _sig(j, string.concat(sp, ".sig"));
        bytes32[12] memory path = _path(j, string.concat(sp, ".authPath"));
        bytes32 digest = vm.parseJsonBytes32(j, string.concat(sp, ".digest"));
        uint256 idx = vm.parseJsonUint(j, string.concat(sp, ".leafIndex"));

        require(h.verify(sig, digest, idx, path, tr.root, tr.pubSeed, tr.kind, tr.epoch), "kit signature rejected");
        require(
            h.leafFromSig(sig, digest, tr.pubSeed, tr.kind, tr.epoch, idx) == vm.parseJsonBytes32(j, string.concat(sp, ".leafHash")),
            "leaf"
        );
        require(!h.verify(sig, ~digest, idx, path, tr.root, tr.pubSeed, tr.kind, tr.epoch), "other digest accepted");
        require(!h.verify(sig, digest, idx ^ 1, path, tr.root, tr.pubSeed, tr.kind, tr.epoch), "wrong index accepted");
        require(!h.verify(sig, digest, idx, path, tr.root, tr.pubSeed, tr.kind ^ 1, tr.epoch), "wrong kind accepted");
        require(!h.verify(sig, digest, idx, path, tr.root, tr.pubSeed, tr.kind, tr.epoch + 1), "wrong epoch accepted");
        sig[s % 67] = keccak256(abi.encode(sig[s % 67]));
        require(!h.verify(sig, digest, idx, path, tr.root, tr.pubSeed, tr.kind, tr.epoch), "tampered signature accepted");
    }

    /// The contract's digits equal the kit's for the reference cases.
    function test_digitsMatch() public view {
        string memory j = vm.readFile("../../test/vectors/reference/wots.json");
        for (uint256 c; c < 5; ++c) {
            string memory p = string.concat(".cases[", vm.toString(c), "]");
            uint256[] memory want = vm.parseJsonUintArray(j, string.concat(p, ".digits"));
            uint256[67] memory got = h.digits(vm.parseJsonBytes32(j, string.concat(p, ".digest")));
            for (uint256 i; i < 67; ++i) require(got[i] == want[i], "digit");
        }
    }

    /// The reference signed batch verifies (the kit reproduces it byte for byte in test/reference-vectors.test.ts).
    function test_referenceSignatureVerifies() public view {
        string memory j = vm.readFile("../../test/vectors/reference/tree.json");
        require(
            h.verify(
                _sig(j, ".signed.sig"),
                vm.parseJsonBytes32(j, ".signed.digest"),
                1,
                _path(j, ".paths.1"),
                vm.parseJsonBytes32(j, ".root"),
                vm.parseJsonBytes32(j, ".pubSeed"),
                0,
                0
            ),
            "reference signature rejected"
        );
    }
}
