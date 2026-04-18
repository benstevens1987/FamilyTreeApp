import React, { useState, useEffect, useCallback, useMemo } from 'https://esm.sh/react@18';
import { createRoot } from 'https://esm.sh/react-dom@18/client';
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState, useEdgesState } from 'https://esm.sh/@xyflow/react@12.0.0';
import dagre from 'https://esm.sh/dagre@0.8.5';

// Parser
function parseGedcom(text) {
  const lines = text.split('\n');
  const individuals = {};
  const families = {};
  const media = {};
  
  let currentObj = null;
  let currentType = null;
  let currentId = null;
  
  for (const line of lines) {
    const match = line.match(/^\s*(\d+)\s+(@([^@]+)@\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?/);
    if (!match) continue;
    
    const level = parseInt(match[1], 10);
    const id = match[3];
    const tag = match[4];
    const value = match[5] ? match[5].trim() : '';
    
    if (level === 0) {
      if (id) {
        currentId = id;
        currentType = tag;
        if (tag === 'INDI') {
          individuals[id] = { id, name: '', sex: '', birth: '', death: '', familiesAsChild: [], familiesAsSpouse: [], photos: [] };
          currentObj = individuals[id];
        } else if (tag === 'FAM') {
          families[id] = { id, husband: null, wife: null, children: [] };
          currentObj = families[id];
        } else if (tag === 'OBJE') {
          media[id] = { id, file: '' };
          currentObj = media[id];
        } else {
          currentObj = null;
        }
      }
    } else if (level === 1 && currentObj) {
      if (currentType === 'INDI') {
        if (tag === 'NAME') currentObj.name = value.replace(/\//g, '');
        else if (tag === 'SEX') currentObj.sex = value;
        else if (tag === 'FAMC') currentObj.familiesAsChild.push(value.replace(/@/g, ''));
        else if (tag === 'FAMS') currentObj.familiesAsSpouse.push(value.replace(/@/g, ''));
        else if (tag === 'BIRT' || tag === 'DEAT') currentObj._lastEvent = tag;
        else if (tag === 'OBJE') currentObj.photos.push(value.replace(/@/g, ''));
      } else if (currentType === 'FAM') {
        if (tag === 'HUSB') currentObj.husband = value.replace(/@/g, '');
        else if (tag === 'WIFE') currentObj.wife = value.replace(/@/g, '');
        else if (tag === 'CHIL') currentObj.children.push(value.replace(/@/g, ''));
      } else if (currentType === 'OBJE') {
        if (tag === 'FILE') currentObj.file = value;
      }
    } else if (level === 2 && currentObj) {
        if (currentType === 'INDI' && currentObj._lastEvent) {
            if (tag === 'DATE') {
                if (currentObj._lastEvent === 'BIRT') currentObj.birth = value;
                if (currentObj._lastEvent === 'DEAT') currentObj.death = value;
            }
        }
    }
  }
  return { individuals, families, media };
}

const CustomNode = ({ data }) => {
  const isFemale = data.sex === 'F';
  return (
    <div className={`custom-node ${isFemale ? 'female' : 'male'}`}>
      <Handle type="target" position={Position.Top} style={{ visibility: 'hidden' }} />
      {data.photo ? (
        <img src={data.photo} className="node-image" alt={data.name} />
      ) : (
        <div className="node-image-placeholder">
          {data.name ? data.name.charAt(0) : '?'}
        </div>
      )}
      <div className="node-name">{data.name}</div>
      <div className="node-dates">
        {data.birth && <span>* {data.birth}</span>}
        {data.birth && data.death && <br/>}
        {data.death && <span>+ {data.death}</span>}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ visibility: 'hidden' }} />
    </div>
  );
};

const nodeTypes = { custom: CustomNode };

const getLayoutedElements = (nodes, edges, direction = 'TB') => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));

  const nodeWidth = 220;
  const nodeHeight = 300;

  dagreGraph.setGraph({ rankdir: direction, ranksep: 100, nodesep: 100 });

  nodes.forEach((node) => {
    // Make family nodes smaller in dagre layout
    const w = node.id.startsWith('fam-') ? 20 : nodeWidth;
    const h = node.id.startsWith('fam-') ? 20 : nodeHeight;
    dagreGraph.setNode(node.id, { width: w, height: h });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  const layoutedNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    const w = node.id.startsWith('fam-') ? 20 : nodeWidth;
    const h = node.id.startsWith('fam-') ? 20 : nodeHeight;
    return {
      ...node,
      targetPosition: 'top',
      sourcePosition: 'bottom',
      position: {
        x: nodeWithPosition.x - w / 2,
        y: nodeWithPosition.y - h / 2,
      },
    };
  });

  return { nodes: layoutedNodes, edges };
};

function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  useEffect(() => {
    const rawData = window.GEDCOM_DATA;
    if (!rawData) return;

    const { individuals, families, media } = parseGedcom(rawData);
    
    const newNodes = [];
    const newEdges = [];

    // Add Individuals
    Object.values(individuals).forEach(ind => {
      let photoUrl = null;
      if (ind.photos.length > 0) {
         const mId = ind.photos[0];
         if (media[mId] && media[mId].file) {
             let f = media[mId].file;
             if (!f.startsWith('http')) {
                 f = 'data/' + f;
             }
             photoUrl = f;
         }
      }

      newNodes.push({
        id: ind.id,
        type: 'custom',
        data: { 
          name: ind.name, 
          sex: ind.sex, 
          birth: ind.birth, 
          death: ind.death,
          photo: photoUrl
        },
        position: { x: 0, y: 0 }
      });
    });

    // Add Families
    Object.values(families).forEach(fam => {
      const famNodeId = `fam-${fam.id}`;
      newNodes.push({
        id: famNodeId,
        data: { label: '' },
        position: { x: 0, y: 0 },
        style: { width: 10, height: 10, background: '#38bdf8', borderRadius: '50%', border: 'none' }
      });

      // Parents to family node
      if (fam.husband) {
        newEdges.push({
          id: `e-${fam.husband}-${famNodeId}`,
          source: fam.husband,
          target: famNodeId,
          type: 'smoothstep',
          style: { stroke: '#94a3b8', strokeWidth: 2 }
        });
      }
      if (fam.wife) {
        newEdges.push({
          id: `e-${fam.wife}-${famNodeId}`,
          source: fam.wife,
          target: famNodeId,
          type: 'smoothstep',
          style: { stroke: '#f472b6', strokeWidth: 2 }
        });
      }

      // Family node to children
      fam.children.forEach(child => {
        newEdges.push({
          id: `e-${famNodeId}-${child}`,
          source: famNodeId,
          target: child,
          type: 'smoothstep',
          style: { stroke: '#cbd5e1', strokeWidth: 2 }
        });
      });
    });

    const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(newNodes, newEdges);
    setNodes(layoutedNodes);
    setEdges(layoutedEdges);
  }, []);

  return (
    <>
      <div className="header">
        <h1>Family Tree</h1>
      </div>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.1}
        className="dark"
      >
        <Background color="#334155" gap={16} />
        <Controls style={{ background: 'rgba(30,41,59,0.8)', border: 'none', fill: 'white' }} />
      </ReactFlow>
    </>
  );
}

const root = createRoot(document.getElementById('root'));
root.render(<App />);
