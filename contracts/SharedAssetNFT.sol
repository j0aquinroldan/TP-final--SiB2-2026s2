// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";

interface ISharedAssetAccessManager {
    function hasRole(bytes32 role, address account) external view returns (bool);
    function CONSUMER_ROLE() external view returns (bytes32);
}

/// @title SharedAssetNFT
/// @notice ERC-1155 registry for community-owned physical assets and reservations.
contract SharedAssetNFT is ERC1155 {
    enum AssetType {
        OPEN,
        INVESTMENT
    }

    struct Asset {
        uint256 assetId;
        AssetType assetType;
        string assetUri;
        bytes32 deviceHash;
        uint256 slotDuration;
        uint256 fractionSupply;
        uint256 fractionPrice;
        uint256 walletCap;
        uint256 saleDeadline;
    }

    struct Reservation {
        address reserver;
        uint256 slotId;
        uint256 assetId;
        bool completed;
    }

    ISharedAssetAccessManager public accessManager;
    address public communityDAO;
    uint256 public nextAssetId;

    mapping(uint256 => Asset) public assets;
    mapping(bytes32 => uint256) public assetIdByDeviceHash;
    mapping(uint256 => mapping(uint256 => Reservation)) private _reservations;
    mapping(uint256 => mapping(address => uint256)) public activeReservations;
    mapping(uint256 => mapping(address => uint256[2])) private _reservationSlots;

    uint256 public constant MAX_ADVANCE = 30 days;

    event AssetCreated(
        uint256 indexed assetId,
        AssetType indexed assetType,
        bytes32 indexed deviceHash,
        string assetUri,
        uint256 slotDuration
    );
    event AssetReserved(uint256 indexed assetId, uint256 indexed slotId, address indexed reserver);
    event ReservationCancelled(uint256 indexed assetId, uint256 indexed slotId, address indexed reserver);
    event ReservationCompleted(uint256 indexed assetId, uint256 indexed slotId, address indexed reserver);
    event CommunityDAOUpdated(address indexed newDAO);
    event AccessManagerUpdated(address indexed newAccessManager);

    constructor(address dao_, address accessManager_) ERC1155("") {
        require(dao_ != address(0), "SharedAssetNFT: DAO is zero address");
        require(accessManager_ != address(0), "SharedAssetNFT: Access manager is zero address");
        communityDAO = dao_;
        accessManager = ISharedAssetAccessManager(accessManager_);
    }

    modifier onlyDAO() {
        require(msg.sender == communityDAO, "SharedAssetNFT: Only DAO");
        _;
    }

    modifier onlyRegisteredNeighbor() {
        require(
            accessManager.hasRole(accessManager.CONSUMER_ROLE(), msg.sender),
            "SharedAssetNFT: Not a registered neighbor"
        );
        _;
    }

    /// @notice Actualiza la direccion del contrato de gobernanza / DAO.
    function setCommunityDAO(address newDAO) external onlyDAO {
        require(newDAO != address(0), "SharedAssetNFT: DAO is zero address");
        communityDAO = newDAO;
        emit CommunityDAOUpdated(newDAO);
    }

    /// @notice Actualiza la direccion del contrato AccessManager.
    function setAccessManager(address newAccessManager) external onlyDAO {
        require(newAccessManager != address(0), "SharedAssetNFT: Access manager is zero address");
        accessManager = ISharedAssetAccessManager(newAccessManager);
        emit AccessManagerUpdated(newAccessManager);
    }

    function createAsset(
        AssetType assetType,
        string calldata assetUri,
        bytes32 deviceHash,
        uint256 slotDuration,
        uint256 fractionSupply,
        uint256 fractionPrice,
        uint256 walletCap,
        uint256 saleDeadline
    ) external onlyDAO returns (uint256 assetId) {
        require(assetType == AssetType.OPEN, "SharedAssetNFT: Investment assets are not enabled");
        require(deviceHash != bytes32(0), "SharedAssetNFT: Device hash is zero");
        require(assetIdByDeviceHash[deviceHash] == 0, "SharedAssetNFT: Device hash already registered");
        require(slotDuration > 0, "SharedAssetNFT: Slot duration is zero");

        assetId = ++nextAssetId;
        assets[assetId] = Asset({
            assetId: assetId,
            assetType: assetType,
            assetUri: assetUri,
            deviceHash: deviceHash,
            slotDuration: slotDuration,
            fractionSupply: fractionSupply,
            fractionPrice: fractionPrice,
            walletCap: walletCap,
            saleDeadline: saleDeadline
        });
        assetIdByDeviceHash[deviceHash] = assetId;

        // Registro de propiedad comunitaria. El DAO debe poder recibir ERC-1155
        // (heredar ERC1155Holder), si no este mint revierte con ERC1155InvalidReceiver.
        _mint(communityDAO, assetId, 1, "");
        emit AssetCreated(assetId, assetType, deviceHash, assetUri, slotDuration);
    }

    function reserve(uint256 assetId, uint256 slotId) external onlyRegisteredNeighbor {
        _reserve(assetId, slotId, msg.sender);
    }

    function reserveByHash(bytes32 deviceHash, uint256 slotId) external onlyRegisteredNeighbor {
        uint256 assetId = assetIdByDeviceHash[deviceHash];
        require(assetId != 0, "SharedAssetNFT: Unknown device hash");
        _reserve(assetId, slotId, msg.sender);
    }

    /// @notice Cancela una reserva cuyo slot todavia no empezo.
    function cancelReservation(uint256 assetId, uint256 slotId) external {
        Reservation storage reservation = _reservations[assetId][slotId];
        require(reservation.reserver == msg.sender, "SharedAssetNFT: Not reservation owner");
        require(block.timestamp < _slotStart(assetId, slotId), "SharedAssetNFT: Slot already started");

        _removeReservationSlot(assetId, msg.sender, slotId);
        activeReservations[assetId][msg.sender]--;
        delete _reservations[assetId][slotId];
        emit ReservationCancelled(assetId, slotId, msg.sender);
    }

    /// @notice Da por terminado el uso antes de que acabe el slot. Libera el cupo
    ///         de reservas activas del vecino. El slot NO se vuelve a abrir.
    function completeReservation(uint256 assetId, uint256 slotId) external {
        Reservation storage reservation = _reservations[assetId][slotId];
        require(reservation.reserver == msg.sender, "SharedAssetNFT: Not reservation owner");
        require(!reservation.completed, "SharedAssetNFT: Reservation already completed");
        require(
            block.timestamp >= _slotStart(assetId, slotId),
            "SharedAssetNFT: Slot not started, use cancelReservation"
        );
        require(block.timestamp < _slotEnd(assetId, slotId), "SharedAssetNFT: Slot already ended");

        reservation.completed = true;
        _removeReservationSlot(assetId, msg.sender, slotId);
        activeReservations[assetId][msg.sender]--;
        emit ReservationCompleted(assetId, slotId, msg.sender);
    }

    function getReservation(uint256 assetId, uint256 slotId) external view returns (Reservation memory) {
        return _reservations[assetId][slotId];
    }

    function isSlotAvailable(uint256 assetId, uint256 slotId) external view returns (bool) {
        return _isSlotAvailable(assetId, slotId);
    }

    function uri(uint256 assetId) public view override returns (string memory) {
        require(assets[assetId].assetId != 0, "SharedAssetNFT: Unknown asset");
        return assets[assetId].assetUri;
    }

    function _reserve(uint256 assetId, uint256 slotId, address reserver) internal {
        Asset storage asset = assets[assetId];
        require(asset.assetId != 0, "SharedAssetNFT: Unknown asset");
        require(asset.assetType == AssetType.OPEN, "SharedAssetNFT: Asset is not open");
        require(slotId > block.timestamp / asset.slotDuration, "SharedAssetNFT: Slot is not in the future");
        require(_slotStart(assetId, slotId) <= block.timestamp + MAX_ADVANCE, "SharedAssetNFT: Slot too far in advance");
        require(_isSlotAvailable(assetId, slotId), "SharedAssetNFT: Slot is already reserved");

        _releaseExpiredReservations(assetId, reserver);
        require(activeReservations[assetId][reserver] < 2, "SharedAssetNFT: Reservation limit reached");

        _reservations[assetId][slotId] = Reservation({
            reserver: reserver,
            slotId: slotId,
            assetId: assetId,
            completed: false
        });
        _addReservationSlot(assetId, reserver, slotId);
        activeReservations[assetId][reserver]++;
        emit AssetReserved(assetId, slotId, reserver);
    }

    function _isSlotAvailable(uint256 assetId, uint256 slotId) internal view returns (bool) {
        return assets[assetId].assetId != 0 && _reservations[assetId][slotId].reserver == address(0);
    }

    function _slotStart(uint256 assetId, uint256 slotId) internal view returns (uint256) {
        return slotId * assets[assetId].slotDuration;
    }

    function _slotEnd(uint256 assetId, uint256 slotId) internal view returns (uint256) {
        return (slotId + 1) * assets[assetId].slotDuration;
    }

    /// @dev Una reserva vence cuando TERMINA su slot (antes vencia al empezar, lo que
    ///      borraba reservas en uso). Las completadas ya salieron del tracking.
    function _releaseExpiredReservations(uint256 assetId, address reserver) internal {
        uint256[2] storage slots = _reservationSlots[assetId][reserver];
        for (uint256 i = 0; i < slots.length; i++) {
            uint256 slotId = slots[i];
            if (slotId != 0 && _slotEnd(assetId, slotId) <= block.timestamp) {
                delete _reservations[assetId][slotId];
                slots[i] = 0;
                activeReservations[assetId][reserver]--;
            }
        }
    }

    function _addReservationSlot(uint256 assetId, address reserver, uint256 slotId) internal {
        uint256[2] storage slots = _reservationSlots[assetId][reserver];
        for (uint256 i = 0; i < slots.length; i++) {
            if (slots[i] == 0) {
                slots[i] = slotId;
                return;
            }
        }
        revert("SharedAssetNFT: Reservation tracking is full");
    }

    function _removeReservationSlot(uint256 assetId, address reserver, uint256 slotId) internal {
        uint256[2] storage slots = _reservationSlots[assetId][reserver];
        for (uint256 i = 0; i < slots.length; i++) {
            if (slots[i] == slotId) {
                slots[i] = 0;
                return;
            }
        }
        revert("SharedAssetNFT: Reservation tracking is missing");
    }

    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override {
        if (from != address(0) && to != address(0)) {
            for (uint256 i = 0; i < ids.length; i++) {
                Asset storage asset = assets[ids[i]];
                if (asset.assetType == AssetType.OPEN) {
                    revert("SharedAssetNFT: Open assets are not transferable");
                }
                require(
                    accessManager.hasRole(accessManager.CONSUMER_ROLE(), from) &&
                    accessManager.hasRole(accessManager.CONSUMER_ROLE(), to),
                    "SharedAssetNFT: Investment transfer requires registered neighbors"
                );
            }
        }
        super._update(from, to, ids, values);
    }
}