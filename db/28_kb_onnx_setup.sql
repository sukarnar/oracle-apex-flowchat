-- Owner: Sukarna Chinchod
--------------------------------------------------------------------------------
-- One-time setup of the embedding model for the knowledge base (a guide for the DBA). Run the steps that
-- apply to you, as the FlowChat parsing schema unless a step says otherwise.
--
-- The model turns text into vectors INSIDE the database: document text and questions never go to an
-- outside service for embedding. Any ONNX text-embedding model that DBMS_VECTOR accepts works; Oracle
-- publishes a ready-made all-MiniLM-L12-v2 (384 dimensions, English) in its "ONNX pipeline models" downloads.
-- Pick a multilingual model if your documents are not in English.
--------------------------------------------------------------------------------

-- 1. Privileges (as a DBA). The schema needs to create mining models; Oracle Text is optional (HYBRID search).
--      grant create mining model to <flowchat_schema>;
--      grant db_developer_role to <flowchat_schema>;      -- or the individual DBMS_VECTOR privileges
--      grant ctxapp to <flowchat_schema>;                 -- optional, for HYBRID collections
--      grant create job to <flowchat_schema>;             -- the FC_KB_INGEST job

-- 2. Put the .onnx file where the database can read it.
--    On your own server (as a DBA):
--      create or replace directory fc_models as '/u01/models';
--      grant read on directory fc_models to <flowchat_schema>;
--    On Autonomous Database: copy it from Object Storage into DATA_PUMP_DIR, for example
--      begin
--        dbms_cloud.get_object(credential_name => 'OBJ_STORE_CRED',
--                              object_uri      => 'https://objectstorage.<region>.oraclecloud.com/n/<ns>/b/<bucket>/o/all_MiniLM_L12_v2.onnx',
--                              directory_name  => 'DATA_PUMP_DIR');
--      end;

-- 3. Load the model (here named FC_EMBED). The JSON describes the model's input and output.
set serveroutput on
declare
  l_n pls_integer;
begin
  select count(*) into l_n from user_mining_models where model_name = 'FC_EMBED';
  if l_n = 0 then
    dbms_vector.load_onnx_model(
      directory  => 'FC_MODELS',                 -- or 'DATA_PUMP_DIR'
      file_name  => 'all_MiniLM_L12_v2.onnx',
      model_name => 'FC_EMBED',
      metadata   => json('{"function":"embedding","embeddingOutput":"embedding","input":{"input":["DATA"]}}'));
    dbms_output.put_line('FC_EMBED loaded');
  else
    dbms_output.put_line('FC_EMBED is already loaded');
  end if;
end;
/

-- 4. Check it: this should print 384 (the model's dimensions).
select vector_dimension_count(vector_embedding(fc_embed using 'How many days of leave do I get?' as data)) dims from dual;

-- 5. Tell FlowChat to use it. Every document is marked PENDING and re-embedded by the FC_KB_INGEST job.
begin
  fc_kb.set_model('FC_EMBED', 384);
  commit;
end;
/

-- 6. The vector index (IVF: needs no VECTOR_MEMORY_SIZE). Optional for a few thousand chunks; create it
--    once the first documents are READY. Re-create it after changing the model.
declare
  l_n pls_integer;
begin
  select count(*) into l_n from user_indexes where index_name = 'FC_KB_CHUNKS_VX';
  if l_n = 0 then
    execute immediate 'create vector index fc_kb_chunks_vx on fc_kb_chunks (embedding)
                         organization neighbor partitions distance cosine with target accuracy 90';
    dbms_output.put_line('FC_KB_CHUNKS_VX created');
  end if;
exception when others then
  dbms_output.put_line('FC_KB_CHUNKS_VX not created: ' || sqlerrm);
end;
/

-- 7. Collections are made and documents uploaded on the designer's Knowledge tab (Admin tab users). From
--    SQL instead:
--      insert into fc_kb_collections (collection_id, title) values ('hr_policies', 'HR policies');
--      declare l_id number; begin
--        l_id := fc_kb.add_document('hr_policies', 'Leave policy', 'leave.pdf', 'application/pdf', <blob>);
--        fc_kb.ingest_document(l_id);   -- or wait for the job
--      end;
