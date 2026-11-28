// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";

// Interfaz adaptada al AccessControl de tu CommunityAccessManager
interface ICommunityAccessManager {
    function hasRole(bytes32 role, address account) external view returns (bool);
    function CONSUMER_ROLE() external view returns (bytes32);
}

/// @dev Hereda ERC1155Holder para poder recibir los tokens ERC-1155 que acuña
///      SharedAssetNFT.createAsset (registro de propiedad comunitaria) y, mas adelante,
///      las fracciones de activos de inversion.
contract CommunityDAO is ERC1155Holder {
    ICommunityAccessManager public immutable accessManager;

    struct Proposal {
        uint256 id;
        address proposer;
        string description;
        uint256 voteCount;
        uint256 deadline;
        bool executed;
        bool canceled;
        mapping(address => bool) hasVoted;
    }

    struct ProposalAction {
        address target;
        uint256 value;
        bytes data;
    }

    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => ProposalAction) public proposalActions;
    uint256 public proposalCount;

    uint256 public constant VOTING_DURATION = 2 minutes;
    uint256 public constant MIN_QUORUM = 2;

    event ProposalCreated(uint256 indexed proposalId, address indexed proposer, string description, uint256 deadline);
    event Voted(uint256 indexed proposalId, address indexed voter);
    event QuorumReached(uint256 indexed proposalId, uint256 voteCount, uint256 reachedAt);
    event ProposalExecuted(uint256 indexed proposalId, address indexed executor);
    event ProposalActionCreated(uint256 indexed proposalId, address indexed target, uint256 value);
    event ProposalCanceled(uint256 indexed proposalId);

    // Valida que el usuario tenga el rol de consumidor asignado en el AccessManager
    modifier onlyMember() {
        bytes32 consumerRole = accessManager.CONSUMER_ROLE();
        require(accessManager.hasRole(consumerRole, msg.sender), "CommunityDAO: User is not a registered consumer");
        _;
    }

    /// @notice Se pasa la direccion del contrato CommunityAccessManager al desplegar
    constructor(address accessManager_) {
        require(accessManager_ != address(0), "CommunityDAO: Invalid access manager address");
        accessManager = ICommunityAccessManager(accessManager_);
    }

    /// @notice Crea una propuesta (solo vecinos con rol de consumidor)
    function createProposal(string calldata description) external onlyMember returns (uint256) {
        return _createProposal(description);
    }

    /// @notice Crea una propuesta que ejecutará una llamada después de ser aprobada.
    function createProposalWithAction(
        string calldata description,
        address target,
        uint256 value,
        bytes calldata data
    ) external onlyMember returns (uint256) {
        require(target != address(0), "CommunityDAO: Invalid action target");

        uint256 proposalId = _createProposal(description);
        proposalActions[proposalId] = ProposalAction({target: target, value: value, data: data});
        emit ProposalActionCreated(proposalId, target, value);
        return proposalId;
    }

    /// @notice Emite 1 voto unico por miembro (1 Miembro = 1 Voto Base)
    function vote(uint256 proposalId) external onlyMember {
        require(proposalId > 0 && proposalId <= proposalCount, "CommunityDAO: Invalid proposal");
        Proposal storage p = proposals[proposalId];

        require(block.timestamp < p.deadline, "CommunityDAO: Voting period has ended");
        require(!p.hasVoted[msg.sender], "CommunityDAO: Member already voted");
        require(!p.canceled, "CommunityDAO: Proposal was canceled");
        require(!p.executed, "CommunityDAO: Proposal already executed");

        p.hasVoted[msg.sender] = true;
        p.voteCount += 1;

        emit Voted(proposalId, msg.sender);

        // Al alcanzar el quorum la propuesta queda aprobada y ejecutable de inmediato,
        // sin esperar a que se agote el plazo de votacion.
        if (p.voteCount == MIN_QUORUM) {
            emit QuorumReached(proposalId, p.voteCount, block.timestamp);
        }
    }

    /// @notice Ejecuta la propuesta apenas alcanza el quorum, sin esperar el cierre de la votacion.
    function executeProposal(uint256 proposalId) external {
        require(proposalId > 0 && proposalId <= proposalCount, "CommunityDAO: Invalid proposal");
        Proposal storage p = proposals[proposalId];

        require(!p.executed, "CommunityDAO: Proposal already executed");
        require(!p.canceled, "CommunityDAO: Proposal was canceled");
        require(p.voteCount >= MIN_QUORUM, "CommunityDAO: Did not reach minimum quorum");

        p.executed = true;

        ProposalAction storage action = proposalActions[proposalId];
        if (action.target != address(0)) {
            (bool success, bytes memory returndata) = action.target.call{value: action.value}(action.data);
            if (!success) {
                assembly {
                    revert(add(returndata, 32), mload(returndata))
                }
            }
        }

        emit ProposalExecuted(proposalId, msg.sender);
    }

    /// @notice Permite al creador cancelar su propuesta mientras siga activa y sin quorum
    function cancelProposal(uint256 proposalId) external {
        require(proposalId > 0 && proposalId <= proposalCount, "CommunityDAO: Invalid proposal");
        Proposal storage p = proposals[proposalId];

        require(msg.sender == p.proposer, "CommunityDAO: Only proposer can cancel");
        require(!p.executed, "CommunityDAO: Cannot cancel executed proposal");
        require(!p.canceled, "CommunityDAO: Proposal was canceled");
        require(block.timestamp < p.deadline, "CommunityDAO: Voting period ended");
        // Una vez que la comunidad aprobo la propuesta el autor ya no puede retirarla.
        require(p.voteCount < MIN_QUORUM, "CommunityDAO: Proposal already reached quorum");

        p.canceled = true;
        emit ProposalCanceled(proposalId);
    }

    /// @notice Helper para verificar desde el frontend si un usuario ya voto
    function hasMemberVoted(uint256 proposalId, address member) external view returns (bool) {
        return proposals[proposalId].hasVoted[member];
    }

    /// @notice Consulta el estado actual de una propuesta para el frontend
    function getState(uint256 proposalId) external view returns (string memory) {
        require(proposalId > 0 && proposalId <= proposalCount, "CommunityDAO: Invalid proposal");
        Proposal storage p = proposals[proposalId];

        if (p.canceled) return "Canceled";
        if (p.executed) return "Executed";
        // El quorum manda sobre el plazo: apenas se alcanza, la propuesta queda aprobada.
        if (p.voteCount >= MIN_QUORUM) return "Succeeded";
        if (block.timestamp < p.deadline) return "Active";
        return "Defeated";
    }

    function _createProposal(string calldata description) internal returns (uint256) {
        proposalCount++;
        Proposal storage p = proposals[proposalCount];
        p.id = proposalCount;
        p.proposer = msg.sender;
        p.description = description;
        p.voteCount = 0;
        p.deadline = block.timestamp + VOTING_DURATION;
        p.executed = false;
        p.canceled = false;

        emit ProposalCreated(proposalCount, msg.sender, description, p.deadline);
        return proposalCount;
    }
}